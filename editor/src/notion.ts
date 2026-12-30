import type { Env, ResourceFields } from './types';

const API = 'https://api.notion.com/v1';

export class NotionError extends Error {
  constructor(message: string, readonly status = 502, readonly upstreamStatus?: number) { super(message); }
}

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
    if (!response.ok) {
      const message = response.status === 403 ? 'Check Notion Resource permissions for the integration'
        : response.status === 401 ? 'Check Notion integration credentials'
        : response.status === 404 ? 'Notion Resource not found or not shared with the integration'
        : `Notion request failed (${response.status})`;
      throw new NotionError(message, response.status, response.status);
    }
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
  requireEditLog() {
    const id = this.env.NOTION_EDIT_LOG_DATA_SOURCE_ID?.trim();
    if (!id) throw new NotionError('Notion edit log is not configured', 503);
    return id;
  }
  async queryLogs(payload: Record<string, unknown> = {}) {
    const id = this.requireEditLog();
    try {
      const result = await this.request(`data_sources/${encodeURIComponent(id)}/query`, { method: 'POST', body: JSON.stringify(payload) });
      if (Array.isArray(result?.results)) return result;
    } catch (caught) {
      if (caught instanceof NotionError) {
        if (caught.status === 404) throw new NotionError('Notion edit log not found or not shared with the integration');
        if ([401, 403].includes(caught.status)) throw new NotionError('Check Notion integration credentials and edit log permissions');
        if (caught.status === 400) throw new NotionError('Check the Notion edit log schema and data source ID');
      }
    }
    throw new NotionError('Notion edit log check failed; no changes made');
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
  async log(properties: Record<string, unknown>) {
    const parent = { type: 'data_source_id', data_source_id: this.requireEditLog() };
    try {
      const entry = await this.request('pages', { method: 'POST', body: JSON.stringify({ parent, properties }) });
      if (entry?.id) return entry;
    } catch (error) {
      // Preserve the insert status without forwarding the upstream response.
      if (error instanceof NotionError && error.upstreamStatus) {
        throw new NotionError('Notion edit log write not confirmed. Check insert permissions and log schema. Changes may already have applied; refresh before retrying', 502, error.upstreamStatus);
      }
    }
    throw new NotionError('Notion edit log write not confirmed. Check insert permissions and log schema. Changes may already have applied; refresh before retrying');
  }
}

export const FIELD_PROPERTIES = {
  name: 'Name', englishTitle: 'English Title', summary: 'Summary', websiteDescription: 'Website Description',
  keywords: 'Keywords', tags: 'Tags', websiteBodyMarkdown: 'Website Body Markdown',
} as const;

const richText = (value: string) => {
  const rich_text = [] as Array<{ type: 'text'; text: { content: string } }>;
  for (let start = 0; start < value.length;) {
    let end = start + 1900;
    if (end < value.length && /[\uDC00-\uDFFF]/.test(value[end])) end--;
    rich_text.push({ type: 'text', text: { content: value.slice(start, end) } });
    start = end;
  }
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

export function assertResourceSchema(schema: any): 'select' | 'status' {
  const reviewType = schema?.properties?.['Review Status']?.type;
  if (reviewType !== 'select' && reviewType !== 'status') throw new Error('resource schema mismatch: Review Status');
  const expected: Record<string, string> = {
    Name: 'title', 'English Title': 'rich_text', Summary: 'rich_text', 'Website Description': 'rich_text',
    Keywords: 'rich_text', Tags: 'multi_select', 'Website Body Markdown': 'rich_text',
    'Website Visibility': 'select',
    'Submitted Hash': 'rich_text', 'Submitted By Email': 'email', 'Submitted At': 'date',
    'Website Path': 'rich_text', 'Website Slug': 'rich_text', Featured: 'checkbox', 'Display Order': 'number',
  };
  for (const [name, type] of Object.entries(expected)) {
    if (schema?.properties?.[name]?.type !== type) throw new Error(`resource schema mismatch: ${name}`);
  }
  return reviewType;
}
