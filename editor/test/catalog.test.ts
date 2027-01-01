import { expect, it, vi } from 'vitest';
import { createApp } from '../src/app';
import type { Env } from '../src/types';
import html from '../public/index.html?raw';

const env: Env = {
  APP_ORIGIN: 'https://editor.example.com', ACCESS_TEAM_DOMAIN: 'test.cloudflareaccess.com', ACCESS_AUD: 'aud',
  ROLE_CONFIG_JSON: JSON.stringify({ admin: ['admin@example.com'], editor: ['editor@example.com'], approver: ['approver@example.com'] }),
  NOTION_API_TOKEN: 'test', NOTION_VERSION: '2026-12-01', NOTION_RESOURCE_DATA_SOURCE_ID: 'resources',
  NOTION_EDIT_LOG_DATA_SOURCE_ID: 'logs', PUBLIC_SITE_BASE_URL: 'https://example.com',
  LOCAL_TEST_BYPASS: 'true', ENVIRONMENT: 'test',
};
function request(fetcher: typeof fetch, role = 'admin', method = 'GET', query = '') {
  return createApp({ fetcher }).fetch(new Request(`${env.APP_ORIGIN}/api/catalog${query}`, {
    method, headers: { 'X-Local-Test-Email': role ? `${role}@example.com` : '' },
  }), env);
}

it('requires a mapped account before any catalog read', async () => {
  const fetcher = vi.fn();
  expect((await request(fetcher, '')).status).toBe(401);
  for (const role of ['unknown']) expect((await request(fetcher, role)).status).toBe(403);
  for (const method of ['POST', 'PUT', 'PATCH', 'DELETE']) expect((await request(fetcher, 'admin', method)).status).toBeGreaterThanOrEqual(400);
  expect(fetcher).not.toHaveBeenCalled();
});

it('keeps admin navigation hidden at first paint', () => {
  for (const tab of ['waiata', 'groups']) expect(html).toContain(`data-go="${tab}" hidden`);
});

const songs = '298090a1-a19f-8012-91ca-000bb1fe288c';
const groups = '41c090a1-a19f-8014-b71c-000b2a73c8cb';
function row(source: string, id: string, name: string, parent = '', group = '') {
  return { id, parent: { data_source_id: source }, properties: {
    'Editor State': { rich_text: id === 'v' ? [{ plain_text: 'Draft' }] : [] }, Name: { title: [{ plain_text: name }] }, Kupu: { rich_text: [{ plain_text: 'not for display' }] },
    'Version Name': { rich_text: parent ? [{ plain_text: 'Ō Wairoa' }] : [] },
    'Website Visibility': { select: { name: parent ? 'Unlisted' : 'Public' } },
    'Parent Waiata': { relation: parent ? [{ id: parent }] : [] },
    Groups: { relation: group ? [{ id: group }] : [] },
  } };
}

it.each(['admin', 'editor', 'approver'])('resolves catalog relations for %s', async role => {
  const calls: string[] = [];
  const result = await request(async (url, init) => {
    const path = new URL(String(url));
    if (!path.pathname.endsWith('/query')) return Response.json({ properties: { 'Editor State': { type: 'rich_text', id: 'a%3Fb' } } });
    calls.push(path.pathname + path.search);
    const second = JSON.parse(String(init?.body)).start_cursor === 'next';
    if (path.pathname.includes(groups)) return Response.json({ results: [row(groups, 'g', 'Rōpū')], has_more: false });
    return Response.json(second ? { results: [row(songs, 'p', 'Song')], has_more: false }
      : { results: [row(songs, 'v', 'Version', 'p', 'g'), row(songs, 'blank', '')], has_more: true, next_cursor: 'next' });
  }, role);
  const path = `/v1/data_sources/${songs}/query?filter_properties=title&filter_properties=%3FoZS&filter_properties=y%60VN&filter_properties=jxrq&filter_properties=oCr%5E&filter_properties=a%3Fb`;
  expect(calls.sort()).toEqual([path, path, `/v1/data_sources/${groups}/query?filter_properties=title&filter_properties=a%3Fb`].sort());
  expect(await result.json()).toEqual({ waiata: [
    { id: 'v', review: 'Draft', name: 'Version', versionName: 'Ō Wairoa', visibility: 'Unlisted', parentIds: ['p'], parents: ['Song'], groups: ['Rōpū'], versions: [] },
    { id: 'p', review: 'Current', name: 'Song', versionName: '', visibility: 'Public', parentIds: [], parents: [], groups: [], versions: ['Ō Wairoa'] },
  ], groups: [{ id: 'g', review: 'Current', name: 'Rōpū', waiata: ['Version'] }] });
});

it('returns no partial results when a catalog page has no continuation cursor', async () => {
  const result = await request(async () => Response.json({ results: [], has_more: true }));
  expect(result.status).toBe(502);
  expect(await result.text()).not.toContain('next_cursor');
});
