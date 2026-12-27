import { describe, expect, it, vi } from 'vitest';
import { managedPayload } from '../src/notion';
import { approveResource, approveUnpublish, requestChanges, saveResource, submitResource } from '../src/workflows';
import type { Env } from '../src/types';

const env: Env = {
  APP_ORIGIN: 'https://editor.example.com', ACCESS_TEAM_DOMAIN: 'team.cloudflareaccess.com', ACCESS_AUD: 'aud',
  NOTION_API_TOKEN: 'secret-token', ROLE_CONFIG_JSON: '{}', NOTION_VERSION: '2026-12-01',
  NOTION_RESOURCE_DATA_SOURCE_ID: 'resource-ds', NOTION_EDIT_LOG_DATA_SOURCE_ID: 'log-ds',
  PUBLIC_SITE_BASE_URL: 'https://example.com',
};

const fields = {
  name: 'Te reo Māori', englishTitle: 'Māori language', summary: 'Kia ora e te whānau',
  websiteDescription: 'He rauemi mā te whānau', keywords: 'māori, reo', tags: ['Mātauranga'],
  websiteBodyMarkdown: '# Kōrero\n\nTēnā koutou',
};

const notionProps = (values = fields, status = 'Draft') => ({
  Name: { type: 'title', title: [{ plain_text: values.name }] },
  'English Title': { type: 'rich_text', rich_text: [{ plain_text: values.englishTitle }] },
  Summary: { type: 'rich_text', rich_text: [{ plain_text: values.summary }] },
  'Website Description': { type: 'rich_text', rich_text: [{ plain_text: values.websiteDescription }] },
  Keywords: { type: 'rich_text', rich_text: [{ plain_text: values.keywords }] },
  Tags: { type: 'multi_select', multi_select: values.tags.map(name => ({ name })) },
  'Website Body Markdown': { type: 'rich_text', rich_text: [{ plain_text: values.websiteBodyMarkdown }] },
  'Review Status': { type: 'status', status: { name: status } },
});

const schema = {
  properties: {
    Name: { type: 'title' }, 'English Title': { type: 'rich_text' }, Summary: { type: 'rich_text' },
    'Website Description': { type: 'rich_text' }, Keywords: { type: 'rich_text' }, Tags: { type: 'multi_select' },
    'Website Body Markdown': { type: 'rich_text' }, 'Review Status': { type: 'status' },
  },
};

function response(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
}

describe('safe Notion save workflow', () => {
  it('chunks long rich text without changing Unicode content', () => {
    const longBody = 'mā'.repeat(1_500);
    const payload = managedPayload({ ...fields, websiteBodyMarkdown: longBody }) as any;
    const chunks = payload['Website Body Markdown'].rich_text;
    expect(chunks.length).toBeGreaterThan(1);
    expect(chunks.every((chunk: any) => chunk.text.content.length <= 1900)).toBe(true);
    expect(chunks.map((chunk: any) => chunk.text.content).join('')).toBe(longBody);
  });

  it('sets Under Review first, verifies it, writes exact allowlisted fields, verifies them, and appends an audit event', async () => {
    const before = { id: 'page-1', properties: notionProps() };
    const fetcher = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(response(schema))
      .mockResolvedValueOnce(response(before))
      .mockResolvedValueOnce(response({ id: 'page-1' }))
      .mockResolvedValueOnce(response({ id: 'page-1', properties: notionProps(fields, 'Under Review') }))
      .mockResolvedValueOnce(response({ id: 'page-1' }))
      .mockResolvedValueOnce(response({ id: 'page-1', properties: notionProps(fields, 'Under Review') }))
      .mockResolvedValueOnce(response({ id: 'log-1' }));

    const result = await saveResource({ id: 'page-1', fields, actor: { email: 'editor@example.com', role: 'editor' }, env, fetcher });
    expect(result.reviewStatus).toBe('Under Review');
    expect(fetcher).toHaveBeenCalledTimes(7);
    const calls = fetcher.mock.calls.map(([input, init]) => ({ url: String(input), method: init?.method, body: init?.body ? JSON.parse(String(init.body)) : undefined }));
    expect(calls[0].url).toBe('https://api.notion.com/v1/data_sources/resource-ds');
    expect(calls[2].body).toEqual({ properties: { 'Review Status': { status: { name: 'Under Review' } } } });
    expect(calls[4].body).toEqual({ properties: {
      Name: { title: [{ type: 'text', text: { content: 'Te reo Māori' } }] },
      'English Title': { rich_text: [{ type: 'text', text: { content: 'Māori language' } }] },
      Summary: { rich_text: [{ type: 'text', text: { content: 'Kia ora e te whānau' } }] },
      'Website Description': { rich_text: [{ type: 'text', text: { content: 'He rauemi mā te whānau' } }] },
      Keywords: { rich_text: [{ type: 'text', text: { content: 'māori, reo' } }] },
      Tags: { multi_select: [{ name: 'Mātauranga' }] },
      'Website Body Markdown': { rich_text: [{ type: 'text', text: { content: '# Kōrero\n\nTēnā koutou' } }] },
    } });
    expect(calls[6].body.parent).toEqual({ data_source_id: 'log-ds' });
    expect(calls[6].body.properties['Actor Email']).toEqual({ email: 'editor@example.com' });
    expect(calls[6].body.properties.Action.title[0].text.content).toBe('saved');
    expect(calls[6].body.properties.Resource).toEqual({ relation: [{ id: 'page-1' }] });
    expect(calls[6].body.properties['Before Hash'].rich_text[0].text.content).toMatch(/^[a-f0-9]{64}$/);
    expect(calls[6].body.properties['After Hash'].rich_text[0].text.content).toMatch(/^[a-f0-9]{64}$/);
  });

  it('fails closed when the data source schema is missing a managed property', async () => {
    const bad = structuredClone(schema); delete (bad.properties as Record<string, unknown>).Summary;
    const fetcher = vi.fn<typeof fetch>().mockResolvedValueOnce(response(bad));
    await expect(saveResource({ id: 'page-1', fields, actor: { email: 'editor@example.com', role: 'editor' }, env, fetcher })).rejects.toThrow('schema');
    expect(fetcher).toHaveBeenCalledTimes(1);
  });

  it('does not log success when exact managed-field readback differs', async () => {
    const mismatch = { ...fields, summary: 'changed elsewhere' };
    const fetcher = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(response(schema)).mockResolvedValueOnce(response({ id: 'page-1', properties: notionProps() }))
      .mockResolvedValueOnce(response({})).mockResolvedValueOnce(response({ id: 'page-1', properties: notionProps(fields, 'Under Review') }))
      .mockResolvedValueOnce(response({})).mockResolvedValueOnce(response({ id: 'page-1', properties: notionProps(mismatch, 'Under Review') }));
    await expect(saveResource({ id: 'page-1', fields, actor: { email: 'editor@example.com', role: 'editor' }, env, fetcher })).rejects.toThrow('readback');
    expect(fetcher).toHaveBeenCalledTimes(6);
  });
});

describe('submission and decision workflows', () => {
  it('submits by appending an audit event while leaving Under Review unchanged', async () => {
    const page = { id: 'page-1', properties: notionProps(fields, 'Under Review') };
    const fetcher = vi.fn<typeof fetch>().mockResolvedValueOnce(response(schema)).mockResolvedValueOnce(response(page)).mockResolvedValueOnce(response({ id: 'log' }));
    const expectedHash = await (await import('../src/workflows')).hashFields(fields);
    const result = await submitResource({ id: 'page-1', expectedHash, actor: { email: 'editor@example.com', role: 'editor' }, env, fetcher });
    expect(result.reviewStatus).toBe('Under Review');
    const body = JSON.parse(String(fetcher.mock.calls[2][1]?.body));
    expect(body.properties.Action.title[0].text.content).toBe('submitted');
    expect(fetcher.mock.calls.some(([, init]) => init?.method === 'PATCH')).toBe(false);
  });

  it('requires a comment and reads back Changes Requested before logging it', async () => {
    await expect(requestChanges({ id: 'page-1', comment: ' ', actor: { email: 'reviewer@example.com', role: 'approver' }, env, fetcher: vi.fn() })).rejects.toThrow('comment');
    const page = { id: 'page-1', properties: notionProps(fields, 'Under Review') };
    const changed = { id: 'page-1', properties: notionProps(fields, 'Changes Requested') };
    const fetcher = vi.fn<typeof fetch>().mockResolvedValueOnce(response(schema)).mockResolvedValueOnce(response(page)).mockResolvedValueOnce(response({})).mockResolvedValueOnce(response(changed)).mockResolvedValueOnce(response({ id: 'log' }));
    await requestChanges({ id: 'page-1', comment: 'Please clarify the opening.', actor: { email: 'reviewer@example.com', role: 'approver' }, env, fetcher });
    expect(JSON.parse(String(fetcher.mock.calls[2][1]?.body))).toEqual({ properties: { 'Review Status': { status: { name: 'Changes Requested' } } } });
    expect(JSON.parse(String(fetcher.mock.calls[4][1]?.body)).properties.Comment.rich_text[0].text.content).toBe('Please clarify the opening.');
  });

  it('uses a distinct approver-only transition for approved unpublishing', async () => {
    await expect(approveUnpublish({ id: 'page-1', reason: 'Retired', actor: { email: 'editor@example.com', role: 'editor' }, env, fetcher: vi.fn() })).rejects.toThrow('approver');
    const page = { id: 'page-1', properties: notionProps(fields, 'Under Review') };
    const approved = { id: 'page-1', properties: notionProps(fields, 'Approved for Unpublishing') };
    const fetcher = vi.fn<typeof fetch>().mockResolvedValueOnce(response(schema)).mockResolvedValueOnce(response(page)).mockResolvedValueOnce(response({})).mockResolvedValueOnce(response({})).mockResolvedValueOnce(response(approved)).mockResolvedValueOnce(response({}));
    const result = await approveUnpublish({ id: 'page-1', reason: 'No longer current', actor: { email: 'reviewer@example.com', role: 'approver' }, env, fetcher });
    expect(result.reviewStatus).toBe('Approved for Unpublishing');
    expect(JSON.parse(String(fetcher.mock.calls[3][1]?.body))).toEqual({ properties: { 'Review Status': { status: { name: 'Approved for Unpublishing' } } } });
  });
});

describe('approval workflow', () => {
  it('forbids editors from approving', async () => {
    await expect(approveResource({ id: 'page-1', expectedHash: 'x', reason: '', actor: { email: 'editor@example.com', role: 'editor' }, env, fetcher: vi.fn() })).rejects.toThrow('approver');
  });

  it('forbids approver self-approval but permits admin with an explicit reason', async () => {
    const page = { id: 'page-1', properties: { ...notionProps(fields, 'Under Review'), 'Last Edited By Email': { type: 'email', email: 'reviewer@example.com' } } };
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(response(schema)).mockResolvedValueOnce(response(schema)).mockResolvedValueOnce(response(page));
    await expect(approveResource({ id: 'page-1', expectedHash: 'any', reason: '', actor: { email: 'reviewer@example.com', role: 'approver' }, env, fetcher })).rejects.toThrow('self-approval');
    await expect(approveResource({ id: 'page-1', expectedHash: 'any', reason: '', actor: { email: 'reviewer@example.com', role: 'admin' }, env, fetcher: vi.fn<typeof fetch>().mockResolvedValueOnce(response(schema)).mockResolvedValueOnce(response(page)) })).rejects.toThrow('reason');
  });

  it('detects self-approval from the append-only editing log', async () => {
    const page = { id: 'page-1', properties: notionProps(fields, 'Under Review') };
    const logRow = { properties: { 'Actor Email': { type: 'email', email: 'reviewer@example.com' } } };
    const fetcher = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(response(schema)).mockResolvedValueOnce(response(page))
      .mockResolvedValueOnce(response({ results: [logRow] }));
    await expect(approveResource({ id: 'page-1', expectedHash: 'any', reason: '', actor: { email: 'reviewer@example.com', role: 'approver' }, env, fetcher })).rejects.toThrow('self-approval');
  });

  it('records approve intent before setting Approved last, verifies it, then records approved', async () => {
    const page = { id: 'page-1', properties: { ...notionProps(fields, 'Under Review'), 'Last Edited By Email': { type: 'email', email: 'editor@example.com' } } };
    const fetcher = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(response(schema)).mockResolvedValueOnce(response(page))
      .mockResolvedValueOnce(response({ id: 'intent' })).mockResolvedValueOnce(response({ id: 'page-1' }))
      .mockResolvedValueOnce(response({ id: 'page-1', properties: notionProps(fields, 'Approved') }))
      .mockResolvedValueOnce(response({ id: 'approved' }));
    const result = await approveResource({ id: 'page-1', expectedHash: 'any', reason: '', actor: { email: 'reviewer@example.com', role: 'approver' }, env, fetcher });
    const actions = fetcher.mock.calls.map(([, init]) => init?.body ? JSON.parse(String(init.body)) : null).filter(Boolean);
    expect(actions[0].parent).toEqual({ data_source_id: 'log-ds' });
    expect(actions[0].properties.Action.title[0].text.content).toBe('approve intent');
    expect(actions[1]).toEqual({ properties: { 'Review Status': { status: { name: 'Approved' } } } });
    expect(actions[2].properties.Action.title[0].text.content).toBe('approved');
    expect(result.reviewStatus).toBe('Approved');
  });
});
