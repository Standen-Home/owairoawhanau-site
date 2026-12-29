import { describe, expect, it, vi } from 'vitest';
import { NotionClient, assertResourceSchema, isActuallySubmitted, resourceMetadata, submissionMetadata } from '../src/notion';
import type { Env } from '../src/types';

const env: Env = {
  APP_ORIGIN: 'https://editor.example.com', ACCESS_TEAM_DOMAIN: 'team.cloudflareaccess.com', ACCESS_AUD: 'aud',
  NOTION_API_TOKEN: 'token', ROLE_CONFIG_JSON: '{}', NOTION_VERSION: '2026-12-01',
  NOTION_RESOURCE_DATA_SOURCE_ID: 'resource-ds', NOTION_EDIT_LOG_DATA_SOURCE_ID: 'log-ds', PUBLIC_SITE_BASE_URL: 'https://example.com',
};
const response = (body: unknown) => new Response(JSON.stringify(body), { headers: { 'content-type': 'application/json' } });

it('queries Resources without calling Workers fetch as a NotionClient method', async () => {
  const workerFetch = async function (this: unknown) {
    if (this !== undefined && this !== globalThis) throw new TypeError('Illegal invocation');
    return response({ results: [] });
  };
  await expect(new NotionClient(env, workerFetch).query()).resolves.toEqual({ results: [] });
});

describe('Resource ownership', () => {
  it.each([
    { type: 'data_source_id', data_source_id: 'other-ds' },
    { type: 'database_id', database_id: 'other-ds' },
  ])('rejects a fetched page outside the configured Resource data source', async (parent) => {
    const client = new NotionClient(env, vi.fn<typeof fetch>().mockResolvedValue(response({ id: 'foreign', parent, properties: {} })));
    await expect(client.page('foreign')).rejects.toThrow('resource data source');
  });

  it.each([
    { type: 'data_source_id', data_source_id: 'resource-ds' },
    { type: 'database_id', database_id: 'resource-ds' },
  ])('accepts current Notion parent shapes for the configured Resource data source', async (parent) => {
    const page = { id: 'owned', parent, properties: {} };
    const client = new NotionClient(env, vi.fn<typeof fetch>().mockResolvedValue(response(page)));
    await expect(client.page('owned')).resolves.toEqual(page);
  });
});
