import type { NotionClient } from './notion';

// Fixed importer sources and URL-encoded property IDs: Name, Groups, Parent Waiata.
const songs = '298090a1-a19f-8012-91ca-000bb1fe288c';
const groups = '41c090a1-a19f-8014-b71c-000b2a73c8cb';
type Row = { id: string; name: string; parents: string[]; groups: string[] };

async function readRows(client: NotionClient, source: typeof songs | typeof groups) {
  const fields = source === songs ? 'title&filter_properties=%3FoZS&filter_properties=y%60VN' : 'title';
  const rows = new Map<string, Row>();
  const seen = new Set<string>();
  let cursor: string | undefined;
  do {
    const page = await client.request(`data_sources/${source}/query?filter_properties=${fields}`, {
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
      rows.set(item.id, { id: item.id, name, parents: links('Parent Waiata'), groups: links('Groups') });
    }
    if (!page.has_more) break;
    cursor = page.next_cursor;
    if (!cursor || seen.has(cursor) || seen.size >= 50) throw new Error('Invalid catalog cursor');
    seen.add(cursor);
  } while (cursor);
  return rows;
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
    name: row.name,
    parents: relate(row.parents, waiata, versions, row.name),
    groups: relate(row.groups, ropu, repertoire, row.name),
  }));
  return {
    waiata: Array.from(waiata.keys(), (id, i) => ({ ...entries[i], versions: versions.get(id) ?? [] })),
    groups: Array.from(ropu.values(), row => ({ name: row.name, waiata: repertoire.get(row.id) ?? [] })),
  };
}
