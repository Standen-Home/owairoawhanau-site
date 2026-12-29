import type { Env, ResourceFields } from './types';

const API = 'https://api.notion.com/v1';

export class NotionError extends Error {}

export class NotionClient {
  constructor(private env: Env, private fetcher: typeof fetch = fetch) {}

  async request(path: string, init: RequestInit = {}): Promise<any> {
    // Workers rejects native fetch when called with the client as its receiver.
    const { fetcher } = this;
    const response = await fetcher(`${API}/${path.replace(/^\//, '')}`, {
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
  private assertResourcePage(page: any): any {
    const parentId = page?.parent?.data_source_id ?? page?.parent?.database_id;
    if (parentId !== this.env.NOTION_RESOURCE_DATA_SOURCE_ID) throw new NotionError('page does not belong to configured resource data source');
    return page;
  }
  async page(id: string) { return this.assertResourcePage(await this.request(`pages/${encodeURIComponent(id)}`)); }
  patch(id: string, properties: Record<string, unknown>) {
    return this.request(`pages/${encodeURIComponent(id)}`, { method: 'PATCH', body: JSON.stringify({ properties }) });
  }
  async query(payload: Record<string, unknown> = {}) {
    const result = await this.request(`data_sources/${this.env.NOTION_RESOURCE_DATA_SOURCE_ID}/query`, { method: 'POST', body: JSON.stringify(payload) });
    for (const page of result?.results ?? []) this.assertResourcePage(page);
    return result;
  }
  queryLogs(payload: Record<string, unknown> = {}) {
    return this.request(`data_sources/${this.env.NOTION_EDIT_LOG_DATA_SOURCE_ID}/query`, { method: 'POST', body: JSON.stringify(payload) });
  }
  async operationCompleted(idempotencyKey: string, actorEmail: string, action: string, resourceId: string): Promise<boolean> {
    const result = await this.queryLogs({
      filter: { and: [
        { property: 'Idempotency Key', rich_text: { equals: idempotencyKey } },
        { property: 'Actor Email', email: { equals: actorEmail } },
        { property: 'Action', title: { equals: action } },
        { property: 'Resource', relation: { contains: resourceId } },
      ] },
      page_size: 1,
    });
    return Boolean(result?.results?.length);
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

export function websiteVisibility(page: any): string {
  const property = page?.properties?.['Website Visibility'];
  return property?.select?.name ?? property?.status?.name ?? '';
}

export function submissionMetadata(page: any): { hash: string; email: string; at: string } {
  const properties = page?.properties ?? {};
  return {
    hash: plain(properties['Submitted Hash'], 'rich_text'),
    email: String(properties['Submitted By Email']?.email ?? '').trim().toLowerCase(),
    at: String(properties['Submitted At']?.date?.start ?? ''),
  };
}

export function isActuallySubmitted(page: any, currentHash?: string): boolean {
  const submission = submissionMetadata(page);
  return reviewStatus(page) === 'Under Review' && Boolean(submission.hash && submission.email && submission.at)
    && (!currentHash || submission.hash === currentHash);
}

export function resourceMetadata(page: any): { path: string; slug: string } {
  const properties = page?.properties ?? {};
  return {
    path: plain(properties['Website Path'], 'rich_text'),
    slug: plain(properties['Website Slug'], 'rich_text'),
  };
}

export function publicationRevision(page: any) {
  const properties = page?.properties ?? {};
  return {
    ...managedFields(page),
    websitePath: plain(properties['Website Path'], 'rich_text'),
    websiteSlug: plain(properties['Website Slug'], 'rich_text'),
    websiteVisibility: websiteVisibility(page),
    featured: Boolean(properties.Featured?.checkbox),
    displayOrder: properties['Display Order']?.number ?? null,
  };
}

export function assertResourceSchema(schema: any): void {
  const expected: Record<string, string> = {
    Name: 'title', 'English Title': 'rich_text', Summary: 'rich_text', 'Website Description': 'rich_text',
    Keywords: 'rich_text', Tags: 'multi_select', 'Website Body Markdown': 'rich_text', 'Review Status': 'status',
    'Website Visibility': 'select',
    'Submitted Hash': 'rich_text', 'Submitted By Email': 'email', 'Submitted At': 'date',
    'Website Path': 'rich_text', 'Website Slug': 'rich_text', Featured: 'checkbox', 'Display Order': 'number',
  };
  for (const [name, type] of Object.entries(expected)) {
    if (schema?.properties?.[name]?.type !== type) throw new Error(`resource schema mismatch: ${name}`);
  }
}
