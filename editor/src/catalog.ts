import type { NotionClient } from './notion';

// Fixed importer sources and URL-encoded property IDs: Name, Groups, Parent Waiata, Version Name, Website Visibility.
export const songs = '298090a1-a19f-8012-91ca-000bb1fe288c';
export const groups = '41c090a1-a19f-8014-b71c-000b2a73c8cb';
export function editorState(props: any) {
  const state = props['Editor State']?.rich_text?.map((part: any) => part.plain_text ?? part.text?.content).join('');
  if (state === '') return 'Current';
  if (!['Draft', 'Submitted', 'Changes Requested', 'Approved'].includes(state)) throw new Error('Invalid Editor State');
  return String(state);
}

type Row = { review: string; id: string; name: string; versionName: string; visibility: string; parents: string[]; groups: string[] };

async function readRows(client: NotionClient, source: typeof songs | typeof groups) {
  const schema = await client.request(`data_sources/${source}`);
  const state = schema.properties['Editor State'];
  if (state?.type !== 'rich_text' || !state.id) throw new Error('Missing Editor State');
  const fields = source === songs ? 'title&filter_properties=%3FoZS&filter_properties=y%60VN&filter_properties=jxrq&filter_properties=oCr%5E' : 'title';
  const rows = new Map<string, Row>();
  const seen = new Set<string>();
  let cursor: string | undefined;
  do {
    const page = await client.request(`data_sources/${source}/query?filter_properties=${fields}&filter_properties=${encodeURIComponent(decodeURIComponent(state.id))}`, {
      method: 'POST', headers: { 'Notion-Version': '2026-03-11' },
      body: JSON.stringify({ page_size: 100, start_cursor: cursor }),
    });
    if (!Array.isArray(page.results) || typeof page.has_more !== 'boolean') throw new Error('Invalid catalog page');
    for (const item of page.results) {
      if (item.parent?.data_source_id !== source || !item.id) throw new Error('Unexpected catalog source');
      if (item.archived || item.in_trash) continue;
      const props = item.properties;
      const name = props.Name.title.map((part: { plain_text: string; type?: string }) =>
        !part.type || part.type === 'text' ? part.plain_text : '').join('').trim();
      if (!name) continue;
      const links = (field: string): string[] => {
        if (source === groups) return [];
        const prop = props[field];
        if (!Array.isArray(prop?.relation) || prop.has_more) throw new Error('Incomplete catalog relation');
        return prop.relation.map((ref: { id: string }) => ref.id);
      };
      const versionName = props['Version Name']?.rich_text?.map((part: { plain_text: string; type?: string }) =>
        !part.type || part.type === 'text' ? part.plain_text : '').join('').trim() || '';
      const visibility = props['Website Visibility']?.select?.name || '';
      rows.set(item.id, { id: item.id, versionName, visibility, review: editorState(props), name, parents: links('Parent Waiata'), groups: links('Groups') });
    }
    if (!page.has_more) break;
    cursor = page.next_cursor;
    if (!cursor || seen.has(cursor) || seen.size >= 50) throw new Error('Invalid catalog cursor');
    seen.add(cursor);
  } while (cursor);
  return rows;
}

export async function groupChoices(client: NotionClient) {
  return Array.from((await readRows(client, groups)).values(), ({ id, name }) => ({ id, name }));
}

export async function readCatalog(client: NotionClient) {
  const [waiata, ropu] = await Promise.all([readRows(client, songs), readRows(client, groups)]);
  const versions = new Map<string, string[]>();
  const repertoire = new Map<string, string[]>();
  function relate(ids: string[], target: Map<string, Row>, reverse: Map<string, string[]>, name: string) {
    const names: string[] = [];
    for (const id of ids) {
      const row = target.get(id);
      if (!row) continue;
      names.push(row.name);
      if (!reverse.has(id)) reverse.set(id, []);
      reverse.get(id)!.push(name);
    }
    return names;
  }
  const entries = Array.from(waiata.values(), row => ({
    id: row.id, review: row.review, name: row.name, versionName: row.versionName, visibility: row.visibility,
    parentIds: row.parents.filter(id => waiata.has(id)),
    parents: relate(row.parents, waiata, versions, row.versionName || row.name),
    groups: relate(row.groups, ropu, repertoire, row.name),
  }));
  return {
    waiata: Array.from(waiata.keys(), (id, i) => ({ ...entries[i], versions: versions.get(id) ?? [] })),
    groups: Array.from(ropu.values(), row => ({ id: row.id, review: row.review, name: row.name, waiata: repertoire.get(row.id) ?? [] })),
  };
}
