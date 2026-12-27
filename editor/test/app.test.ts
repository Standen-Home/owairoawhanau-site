import { describe, expect, it, vi } from 'vitest';
import { createApp } from '../src/app';
import type { Env } from '../src/types';

const baseEnv: Env = {
  APP_ORIGIN: 'https://editor.example.com', ACCESS_TEAM_DOMAIN: 'team.cloudflareaccess.com', ACCESS_AUD: 'aud',
  NOTION_API_TOKEN: 'notion-super-secret', ROLE_CONFIG_JSON: JSON.stringify({ editor: ['editor@example.com'], approver: ['reviewer@example.com'], admin: ['admin@example.com'] }),
  NOTION_VERSION: '2026-12-01', NOTION_RESOURCE_DATA_SOURCE_ID: 'resource-ds', NOTION_EDIT_LOG_DATA_SOURCE_ID: 'log-ds',
  PUBLIC_SITE_BASE_URL: 'https://example.com', LOCAL_TEST_BYPASS: 'true', ENVIRONMENT: 'test',
};

const headers = { 'X-Local-Test-Email': 'editor@example.com', Origin: baseEnv.APP_ORIGIN, 'Content-Type': 'application/json', 'Idempotency-Key': 'key-1' };
const request = (path: string, init: RequestInit = {}) => new Request(`https://editor.example.com${path}`, { ...init, headers: { ...headers, ...(init.headers ?? {}) } });
const response = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

const page = { id: 'page-1', url: 'https://notion.so/page-1', properties: {
  Name: { type: 'title', title: [{ plain_text: 'Kōrero' }] }, 'English Title': { type: 'rich_text', rich_text: [{ plain_text: 'Talk' }] },
  Summary: { type: 'rich_text', rich_text: [{ plain_text: 'Tēnā koutou' }] }, 'Website Description': { type: 'rich_text', rich_text: [] },
  Keywords: { type: 'rich_text', rich_text: [] }, Tags: { type: 'multi_select', multi_select: [{ name: 'Tikanga' }] },
  'Website Body Markdown': { type: 'rich_text', rich_text: [{ plain_text: '# Kōrero' }] },
  'Review Status': { type: 'status', status: { name: 'Under Review' } },
}};

describe('HTTP API guardrails', () => {
  it('lists and reads only Resource records through dedicated endpoints', async () => {
    const fetcher = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(response({ results: [page], has_more: false }))
      .mockResolvedValueOnce(response(page));
    const app = createApp({ fetcher });
    const list = await app.fetch(request('/api/resources', { method: 'GET' }), baseEnv);
    expect(list.status).toBe(200);
    expect(await list.json()).toMatchObject({ resources: [{ id: 'page-1', name: 'Kōrero', reviewStatus: 'Under Review' }] });
    const detail = await app.fetch(request('/api/resources/page-1', { method: 'GET' }), baseEnv);
    expect(await detail.json()).toMatchObject({ id: 'page-1', fields: { name: 'Kōrero', summary: 'Tēnā koutou' } });
    const proxy = await app.fetch(request('/api/notion/pages/page-1', { method: 'GET' }), baseEnv);
    expect(proxy.status).toBe(404);
  });

  it('requires same origin, JSON, bounded body, and an idempotency key for writes', async () => {
    const app = createApp({ fetcher: vi.fn() });
    const body = JSON.stringify({ fields: {} });
    expect((await app.fetch(request('/api/resources/page-1', { method: 'PATCH', body, headers: { Origin: 'https://evil.example' } }), baseEnv)).status).toBe(403);
    expect((await app.fetch(request('/api/resources/page-1', { method: 'PATCH', body, headers: { 'Content-Type': 'text/plain' } }), baseEnv)).status).toBe(415);
    expect((await app.fetch(request('/api/resources/page-1', { method: 'PATCH', body, headers: { 'Idempotency-Key': '' } }), baseEnv)).status).toBe(400);
    expect((await app.fetch(request('/api/resources/page-1', { method: 'PATCH', body: JSON.stringify({ value: 'x'.repeat(70_000) }) }), baseEnv)).status).toBe(413);
  });

  it('fails closed when LOCAL_TEST_BYPASS is enabled in production', async () => {
    const app = createApp({ fetcher: vi.fn() });
    const result = await app.fetch(request('/api/resources', { method: 'GET' }), { ...baseEnv, ENVIRONMENT: 'production' });
    expect(result.status).toBe(401);
  });

  it('blocks an editor from approval and never leaks secrets in errors', async () => {
    const app = createApp({ fetcher: vi.fn() });
    const result = await app.fetch(request('/api/resources/page-1/approve', { method: 'POST', body: JSON.stringify({ expectedHash: 'x', reason: '' }) }), baseEnv);
    expect(result.status).toBe(403);
    expect(await result.text()).not.toContain(baseEnv.NOTION_API_TOKEN);
  });

  it('returns security headers, no CORS header, and no-store', async () => {
    const app = createApp({ fetcher: vi.fn<typeof fetch>().mockResolvedValueOnce(response({ results: [], has_more: false })) });
    const result = await app.fetch(request('/api/resources', { method: 'GET' }), baseEnv);
    expect(result.headers.get('content-security-policy')).toContain("default-src 'self'");
    expect(result.headers.get('x-content-type-options')).toBe('nosniff');
    expect(result.headers.get('cache-control')).toBe('no-store');
    expect(result.headers.has('access-control-allow-origin')).toBe(false);
  });

  it('replays the first completed response for a duplicate idempotency key', async () => {
    const schema = { properties: { Name: { type: 'title' }, 'English Title': { type: 'rich_text' }, Summary: { type: 'rich_text' }, 'Website Description': { type: 'rich_text' }, Keywords: { type: 'rich_text' }, Tags: { type: 'multi_select' }, 'Website Body Markdown': { type: 'rich_text' }, 'Review Status': { type: 'status' } } };
    const draft = structuredClone(page); draft.properties['Review Status'].status.name = 'Draft';
    const fetcher = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(response(schema)).mockResolvedValueOnce(response(draft)).mockResolvedValueOnce(response({}))
      .mockResolvedValueOnce(response(page)).mockResolvedValueOnce(response({})).mockResolvedValueOnce(response(page)).mockResolvedValueOnce(response({ id: 'log' }));
    const app = createApp({ fetcher });
    const fields = { name: 'Kōrero', englishTitle: 'Talk', summary: 'Tēnā koutou', websiteDescription: '', keywords: '', tags: ['Tikanga'], websiteBodyMarkdown: '# Kōrero' };
    const first = await app.fetch(request('/api/resources/page-1', { method: 'PATCH', body: JSON.stringify({ fields }) }), baseEnv);
    const second = await app.fetch(request('/api/resources/page-1', { method: 'PATCH', body: JSON.stringify({ fields }) }), baseEnv);
    expect(first.status).toBe(200); expect(second.status).toBe(200);
    expect(await second.text()).toBe(await first.text());
    expect(fetcher).toHaveBeenCalledTimes(7);
  });
});
