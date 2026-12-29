import { describe, expect, it, vi } from 'vitest';
import { managedPayload } from '../src/notion';
import { approveResource, approveUnpublish, hashFields, requestChanges, saveResource, submitResource } from '../src/workflows';
import type { Env, ResourceFields } from '../src/types';

const env: Env = {
  APP_ORIGIN: 'https://editor.example.com', ACCESS_TEAM_DOMAIN: 'team.cloudflareaccess.com', ACCESS_AUD: 'aud',
  NOTION_API_TOKEN: 'secret-token', ROLE_CONFIG_JSON: '{}', NOTION_VERSION: '2026-12-01',
  NOTION_RESOURCE_DATA_SOURCE_ID: 'resource-ds', NOTION_EDIT_LOG_DATA_SOURCE_ID: 'log-ds',
  PUBLIC_SITE_BASE_URL: 'https://example.com', GITHUB_OWNER: 'owner', GITHUB_REPO: 'repo', GITHUB_WORKFLOW: 'import.yml', GITHUB_TOKEN: 'gh-token',
};

const fields: ResourceFields = {
  name: 'Te reo Māori', englishTitle: 'Māori language', summary: 'Kia ora e te whānau',
  websiteDescription: 'He rauemi mā te whānau', keywords: 'māori, reo', tags: ['Mātauranga'],
  websiteBodyMarkdown: '# Kōrero\n\nTēnā koutou',
};

const rich = (value = '') => ({ type: 'rich_text', rich_text: value ? [{ plain_text: value }] : [] });
const schema = { properties: {
  Name: { type: 'title' }, 'English Title': { type: 'rich_text' }, Summary: { type: 'rich_text' },
  'Website Description': { type: 'rich_text' }, Keywords: { type: 'rich_text' }, Tags: { type: 'multi_select' },
  'Website Body Markdown': { type: 'rich_text' }, 'Review Status': { type: 'status' }, 'Website Visibility': { type: 'select' },
  'Submitted Hash': { type: 'rich_text' }, 'Submitted By Email': { type: 'email' }, 'Submitted At': { type: 'date' },
  'Website Path': { type: 'rich_text' }, 'Website Slug': { type: 'rich_text' },
  Featured: { type: 'checkbox' }, 'Display Order': { type: 'number' },
} };

function properties(values: ResourceFields, status = 'Draft', visibility = 'Public') {
  return {
    Name: { type: 'title', title: [{ plain_text: values.name }] },
    'English Title': rich(values.englishTitle), Summary: rich(values.summary),
    'Website Description': rich(values.websiteDescription), Keywords: rich(values.keywords),
    Tags: { type: 'multi_select', multi_select: values.tags.map(name => ({ name })) },
    'Website Body Markdown': rich(values.websiteBodyMarkdown),
    'Review Status': { type: 'status', status: { name: status } },
    'Website Visibility': { type: 'select', select: { name: visibility } },
    'Submitted Hash': rich(), 'Submitted By Email': { type: 'email', email: null }, 'Submitted At': { type: 'date', date: null },
    'Website Path': rich('te-reo.md'), 'Website Slug': rich('te-reo'),
    Featured: { type: 'checkbox', checkbox: false }, 'Display Order': { type: 'number', number: null },
  };
}

function fakeNotion(initial = properties(fields)) {
  let page: any = { id: 'page-1', parent: { data_source_id: 'resource-ds' }, last_edited_time: '2026-12-28T00:00:00.000Z', properties: structuredClone(initial) };
  const logs: any[] = [];
  const patches: any[] = [];
  const fetcher = vi.fn<typeof fetch>(async (input, init = {}) => {
    const url = String(input);
    const method = init.method ?? 'GET';
    const body = init.body ? JSON.parse(String(init.body)) : {};
    if (url.endsWith('/data_sources/resource-ds') && method === 'GET') return Response.json(schema);
    if (url.endsWith('/pages/page-1') && method === 'GET') return Response.json(structuredClone(page));
    if (url.endsWith('/pages/page-1') && method === 'PATCH') {
      patches.push(body.properties);
      page.properties = { ...page.properties, ...structuredClone(body.properties) };
      page.last_edited_time = new Date(Date.parse(page.last_edited_time) + 1000).toISOString();
      return Response.json(structuredClone(page));
    }
    if (url.endsWith('/pages') && method === 'POST') { logs.push(body.properties); return Response.json({ id: `log-${logs.length}` }); }
    if (url.endsWith('/data_sources/log-ds/query') && method === 'POST') return Response.json({ results: [] });
    if (url.includes('/actions/workflows/') && method === 'POST') return new Response(null, { status: 204 });
    throw new Error(`unexpected request ${method} ${url}`);
  });
  return { fetcher, get page() { return page; }, logs, patches };
}

async function submittedFake(author = 'editor@example.com') {
  const fake = fakeNotion(properties(fields, 'Under Review'));
  const hash = await hashFields({ ...fields, websitePath: 'te-reo.md', websiteSlug: 'te-reo', websiteVisibility: 'Public', featured: false, displayOrder: null });
  fake.page.properties['Submitted Hash'] = rich(hash);
  fake.page.properties['Submitted By Email'] = { type: 'email', email: author };
  fake.page.properties['Submitted At'] = { type: 'date', date: { start: '2026-12-28T00:00:00.000Z' } };
  return { fake, hash };
}

describe('safe Resource workflow', () => {
  it('chunks long rich text without changing Unicode content', () => {
    const longBody = 'mā'.repeat(1_500);
    const payload = managedPayload({ ...fields, websiteBodyMarkdown: longBody }) as any;
    expect(payload['Website Body Markdown'].rich_text.map((chunk: any) => chunk.text.content).join('')).toBe(longBody);
    expect(payload['Website Body Markdown'].rich_text.every((chunk: any) => chunk.text.content.length <= 1900)).toBe(true);
  });

  it('preserves percentage prose while checking encoded links independently', async () => {
    const fake = fakeNotion();
    const prose = '50%ABV and 100%Effective';
    const save = (websiteBodyMarkdown: string) => saveResource({ id: 'page-1', fields: { ...fields, websiteBodyMarkdown }, actor: { email: 'editor@example.com', role: 'editor' }, env, fetcher: fake.fetcher });
    await expect(save(`${prose} [bad](java%73cript%253Aalert)`)).rejects.toThrow('unsafe link');
    expect(fake.fetcher).not.toHaveBeenCalled();
    await save(prose);
    expect(fake.patches[0]['Website Body Markdown'].rich_text[0].text.content).toBe(prose);
  });

  it('rejects raw HTML, unsafe links, and oversized content before writing', async () => {
    const fake = fakeNotion();
    await expect(saveResource({ id: 'page-1', fields: { ...fields, websiteBodyMarkdown: '<script>alert(1)</script>' }, actor: { email: 'editor@example.com', role: 'editor' }, env, fetcher: fake.fetcher })).rejects.toThrow('raw HTML');
    await expect(saveResource({ id: 'page-1', fields: { ...fields, websiteBodyMarkdown: '[bad](javascript:alert(1))' }, actor: { email: 'editor@example.com', role: 'editor' }, env, fetcher: fake.fetcher })).rejects.toThrow('unsafe link');
    await expect(saveResource({ id: 'page-1', fields: { ...fields, websiteBodyMarkdown: '[bad][x]\n\n[x]: javascript:alert(1)' }, actor: { email: 'editor@example.com', role: 'editor' }, env, fetcher: fake.fetcher })).rejects.toThrow('unsafe link');
    await expect(saveResource({ id: 'page-1', fields: { ...fields, websiteBodyMarkdown: '[bad][x]\n\n[x]: java&#x73;cript:alert(1)' }, actor: { email: 'editor@example.com', role: 'editor' }, env, fetcher: fake.fetcher })).rejects.toThrow('unsafe link');
    await expect(saveResource({ id: 'page-1', fields: { ...fields, websiteBodyMarkdown: '[bad][x]\n\n[x]: java&NewLine;script:alert(1)' }, actor: { email: 'editor@example.com', role: 'editor' }, env, fetcher: fake.fetcher })).rejects.toThrow('unsafe link');
    expect(fake.fetcher).not.toHaveBeenCalled();
  });

  it('holds publication, invalidates any old submission, writes exact fields, and logs the actor', async () => {
    const existing: any = properties(fields, 'Approved');
    existing['Submitted Hash'] = rich('old');
    existing['Submitted By Email'] = { type: 'email', email: 'old@example.com' };
    existing['Submitted At'] = { type: 'date', date: { start: '2026-12-27T00:00:00.000Z' } };
    const fake = fakeNotion(existing);
    const changed = { ...fields, summary: 'Updated summary' };
    const result = await saveResource({ id: 'page-1', fields: changed, actor: { email: 'editor@example.com', role: 'editor' }, env, fetcher: fake.fetcher });
    expect(result.reviewStatus).toBe('Under Review');
    expect(fake.patches).toHaveLength(1);
    expect(fake.patches[0]).toEqual({
      ...managedPayload(changed),
      'Review Status': { status: { name: 'Under Review' } }, 'Submitted Hash': { rich_text: [] },
      'Submitted By Email': { email: null }, 'Submitted At': { date: null },
    });
    expect(fake.page.properties.Summary.rich_text[0].text.content).toBe('Updated summary');
    expect(fake.logs.at(-1).Action.title[0].text.content).toBe('saved');
  });

  it('records and verifies exact submission metadata', async () => {
    const fake = fakeNotion(properties(fields, 'Under Review'));
    const hash = await hashFields({ ...fields, websitePath: 'te-reo.md', websiteSlug: 'te-reo', websiteVisibility: 'Public', featured: false, displayOrder: null });
    const result = await submitResource({ id: 'page-1', expectedHash: hash, actor: { email: 'editor@example.com', role: 'editor' }, env, fetcher: fake.fetcher });
    expect(result.hash).toBe(hash);
    expect(fake.page.properties['Submitted Hash'].rich_text[0].text.content).toBe(hash);
    expect(fake.page.properties['Submitted By Email'].email).toBe('editor@example.com');
    expect(fake.page.properties['Submitted At'].date.start).toBeTruthy();
    expect(fake.logs.at(-1).Action.title[0].text.content).toBe('submitted');
  });

  it('requires an exact submitted revision and prevents approver self-approval', async () => {
    const { fake, hash } = await submittedFake('reviewer@example.com');
    await expect(approveResource({ id: 'page-1', expectedHash: hash, reason: '', actor: { email: 'reviewer@example.com', role: 'approver' }, env, fetcher: fake.fetcher })).rejects.toThrow('self-approval');
    fake.page.properties['Submitted By Email'].email = 'editor@example.com';
    fake.page.properties.Summary.rich_text = [{ plain_text: 'mutated after submit' }];
    await expect(approveResource({ id: 'page-1', expectedHash: hash, reason: '', actor: { email: 'reviewer@example.com', role: 'approver' }, env, fetcher: fake.fetcher })).rejects.toThrow('proposal hash mismatch');
    fake.page.properties.Summary.rich_text = [{ plain_text: fields.summary }];
    fake.page.properties['Website Slug'].rich_text = [{ plain_text: 'changed-after-submit' }];
    await expect(approveResource({ id: 'page-1', expectedHash: hash, reason: '', actor: { email: 'reviewer@example.com', role: 'approver' }, env, fetcher: fake.fetcher })).rejects.toThrow('proposal hash mismatch');
  });

  it('locks approval, verifies the locked revision, marks Approved last, and leaves dispatch retryable', async () => {
    const { fake, hash } = await submittedFake();
    const result = await approveResource({ id: 'page-1', expectedHash: hash, reason: '', actor: { email: 'reviewer@example.com', role: 'approver' }, env, fetcher: fake.fetcher });
    expect(fake.patches.map(p => p['Review Status']?.status?.name).filter(Boolean)).toEqual(['Approval in Progress', 'Approved']);
    expect(result.reviewStatus).toBe('Approved');
    expect(result.publication.dispatched).toBe(true);
    expect(fake.logs.map(log => log.Action.title[0].text.content)).toEqual(['approved']);
  });

  it('allows changes requests only for a submitted proposal with an exact expected hash', async () => {
    const { fake, hash } = await submittedFake();
    await requestChanges({ id: 'page-1', expectedHash: hash, comment: 'Please clarify.', actor: { email: 'reviewer@example.com', role: 'approver' }, env, fetcher: fake.fetcher });
    expect(fake.page.properties['Review Status'].status.name).toBe('Changes Requested');
    expect(fake.page.properties['Submitted Hash'].rich_text).toEqual([]);
  });

  it('unpublishes only an exact submitted public revision and sets Draft atomically', async () => {
    const { fake, hash } = await submittedFake();
    const result = await approveUnpublish({ id: 'page-1', expectedHash: hash, reason: 'Retired', actor: { email: 'reviewer@example.com', role: 'approver' }, env, fetcher: fake.fetcher });
    expect(result.reviewStatus).toBe('Approved for Unpublishing');
    expect(fake.page.properties['Website Visibility'].select.name).toBe('Draft');
  });

  it('prevents an approver from approving their own unpublishing proposal', async () => {
    const { fake, hash } = await submittedFake('reviewer@example.com');
    await expect(approveUnpublish({ id: 'page-1', expectedHash: hash, reason: 'Retired', actor: { email: 'reviewer@example.com', role: 'approver' }, env, fetcher: fake.fetcher })).rejects.toThrow('self-approval');
    expect(fake.page.properties['Review Status'].status.name).toBe('Under Review');
  });
});
