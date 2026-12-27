import type { Env, ResourceFields } from './types';

const API = 'https://api.notion.com/v1';

export class NotionError extends Error {}

export class NotionClient {
  constructor(private env: Env, private fetcher: typeof fetch = fetch) {}

  async request(path: string, init: RequestInit = {}): Promise<any> {
    const response = await this.fetcher(`${API}/${path.replace(/^\//, '')}`, {
      ...init,
      headers: {
        Authorization: `Bearer ${this.env.NOTION_API_TOKEN}`,
        'Notion-Version': this.env.NOTION_VERSION,
        'Content-Type': 'application/json',
        ...(init.headers ?? {}),
      },
    });
    if (!response.ok) throw new NotionError(`Notion request failed (${response.status})`);
    return response.json();
  }

  schema() { return this.request(`data_sources/${this.env.NOTION_RESOURCE_DATA_SOURCE_ID}`); }
  page(id: string) { return this.request(`pages/${encodeURIComponent(id)}`); }
  patch(id: string, properties: Record<string, unknown>) {
    return this.request(`pages/${encodeURIComponent(id)}`, { method: 'PATCH', body: JSON.stringify({ properties }) });
  }
  query(payload: Record<string, unknown> = {}) {
    return this.request(`data_sources/${this.env.NOTION_RESOURCE_DATA_SOURCE_ID}/query`, { method: 'POST', body: JSON.stringify(payload) });
  }
  queryLogs(payload: Record<string, unknown> = {}) {
    return this.request(`data_sources/${this.env.NOTION_EDIT_LOG_DATA_SOURCE_ID}/query`, { method: 'POST', body: JSON.stringify(payload) });
  }
  log(properties: Record<string, unknown>) {
    return this.request('pages', { method: 'POST', body: JSON.stringify({ parent: { data_source_id: this.env.NOTION_EDIT_LOG_DATA_SOURCE_ID }, properties }) });
  }
}

export const FIELD_PROPERTIES = {
  name: 'Name', englishTitle: 'English Title', summary: 'Summary', websiteDescription: 'Website Description',
  keywords: 'Keywords', tags: 'Tags', websiteBodyMarkdown: 'Website Body Markdown',
} as const;

const richText = (value: string) => {
  const rich_text = [] as Array<{ type: 'text'; text: { content: string } }>;
  for (let start = 0; start < value.length; start += 1900) rich_text.push({ type: 'text', text: { content: value.slice(start, start + 1900) } });
  return { rich_text };
};

export function managedPayload(fields: ResourceFields): Record<string, unknown> {
  return {
    Name: { title: fields.name ? [{ type: 'text', text: { content: fields.name } }] : [] },
    'English Title': richText(fields.englishTitle),
    Summary: richText(fields.summary),
    'Website Description': richText(fields.websiteDescription),
    Keywords: richText(fields.keywords),
    Tags: { multi_select: fields.tags.map((name) => ({ name })) },
    'Website Body Markdown': richText(fields.websiteBodyMarkdown),
  };
}

function plain(property: any, kind: 'title' | 'rich_text'): string {
  return (property?.[kind] ?? []).map((part: any) => part.plain_text ?? part.text?.content ?? '').join('');
}

export function managedFields(page: any): ResourceFields {
  const properties = page?.properties ?? {};
  return {
    name: plain(properties.Name, 'title'),
    englishTitle: plain(properties['English Title'], 'rich_text'),
    summary: plain(properties.Summary, 'rich_text'),
    websiteDescription: plain(properties['Website Description'], 'rich_text'),
    keywords: plain(properties.Keywords, 'rich_text'),
    tags: (properties.Tags?.multi_select ?? []).map((item: any) => String(item.name)),
    websiteBodyMarkdown: plain(properties['Website Body Markdown'], 'rich_text'),
  };
}

export function reviewStatus(page: any): string {
  const property = page?.properties?.['Review Status'];
  return property?.status?.name ?? property?.select?.name ?? '';
}

export function assertResourceSchema(schema: any): void {
  const expected: Record<string, string> = {
    Name: 'title', 'English Title': 'rich_text', Summary: 'rich_text', 'Website Description': 'rich_text',
    Keywords: 'rich_text', Tags: 'multi_select', 'Website Body Markdown': 'rich_text', 'Review Status': 'status',
  };
  for (const [name, type] of Object.entries(expected)) {
    if (schema?.properties?.[name]?.type !== type) throw new Error(`resource schema mismatch: ${name}`);
  }
}
