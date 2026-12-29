import { expect, it, vi } from 'vitest';
import { approveResource, approveUnpublish, requestChanges, submitResource } from '../src/workflows';
import { createApp } from '../src/app';
import type { Env } from '../src/types';

import { VisibilityClaim } from '../src/index';

function claims() {
  const values = new Map<string, string>();
  const storage = { transaction: (fn: Function) => fn({ get: values.get.bind(values), put: values.set.bind(values), delete: values.delete.bind(values) }) };
  const object = new VisibilityClaim({ storage } as unknown as DurableObjectState);
  return { idFromName: (id: string) => id, get: () => ({ fetch: (url: string, init: RequestInit) => object.fetch(new Request(url, init)) }) } as unknown as DurableObjectNamespace;
}

const baseEnv: Env = {
  APP_ORIGIN: 'https://editor.example.com', ACCESS_TEAM_DOMAIN: 'team.cloudflareaccess.com', ACCESS_AUD: 'aud',
  NOTION_API_TOKEN: 'notion-super-secret', ROLE_CONFIG_JSON: JSON.stringify({ editor: ['editor@example.com'], approver: ['reviewer@example.com'], admin: ['admin@example.com'] }),
  NOTION_VERSION: '2026-03-11', NOTION_RESOURCE_DATA_SOURCE_ID: 'resource-ds', NOTION_EDIT_LOG_DATA_SOURCE_ID: 'log-ds',
  PUBLIC_SITE_BASE_URL: 'https://example.com', LOCAL_TEST_BYPASS: 'true', ENVIRONMENT: 'test',
};

const headers = { 'X-Local-Test-Email': 'editor@example.com', Origin: baseEnv.APP_ORIGIN, 'Content-Type': 'application/json', 'Idempotency-Key': 'key-1' };

const fields = { name: 'Kōrero', englishTitle: '', summary: '', websiteDescription: '', keywords: '', tags: ['Reo'], websiteBodyMarkdown: '# Kōrero' };
function save(fetcher: typeof fetch, env = baseEnv, values: unknown = fields) {
  return createApp({ fetcher }).fetch(new Request(`${env.APP_ORIGIN}/api/resources/page-1`, {
    method: 'PATCH', headers, body: JSON.stringify({ fields: values }),
  }), env);
}

function write(fetcher: typeof fetch, body: unknown, action = '', user = 'admin') {
  return createApp({ fetcher }).fetch(new Request(`${baseEnv.APP_ORIGIN}/api/resources/page-1${action}`, {
    method: action ? 'POST' : 'PATCH', headers: { ...headers, 'X-Local-Test-Email': `${user}@example.com` }, body: JSON.stringify(body),
  }), baseEnv);
}

it.each(['/submit', '/approve'])('explains missing visibility before %s without writing', async action => {
  const fake = fixture();
  Object.assign(fake.page.properties, { 'Website Visibility': { select: null }, Public: { checkbox: true } });
  const { hash } = await (await save(fake.fetcher)).json() as { hash: string };
  Object.assign(fake.page.properties, {
    'Submitted Hash': { rich_text: [{ plain_text: hash }] }, 'Submitted By Email': { email: 'editor@example.com' },
    'Submitted At': { date: { start: '2026-12-28' } },
  });
  const result = await write(fake.fetcher, { expectedHash: hash }, action);
  expect(await result.text()).toMatch(/admin.*Website Visibility.*save.*resubmit/i);
  expect(result.status).toBe(400);
  expect(fake.logs).toHaveLength(1);
  expect(fake.transitions).toHaveLength(1);
});

it.each(['Public', 'Unlisted'])('lets only admins initialise blank visibility as %s', async websiteVisibility => {
  const fake = fixture('select');
  const body = { fields, websiteVisibility };
  expect((await write(fake.fetcher, body)).status).toBe(400);
  Object.assign(fake.page.properties, { 'Website Visibility': { select: null } });
  expect((await write(fake.fetcher, body, '', 'editor')).status).toBe(403);
  expect((await write(fake.fetcher, { fields, websiteVisibility: 'Draft' })).status).toBe(400);
  expect(fake.transitions).toHaveLength(0);
  const saved = await write(fake.fetcher, body);
  expect(saved.status).toBe(200);
  expect(fake.page.properties['Website Visibility'].select.name).toBe(websiteVisibility);
  expect(fake.transitions).toHaveLength(1);
  expect(JSON.stringify(fake.logs)).toContain('websiteVisibility');
  const { hash } = await saved.json() as { hash: string };
  expect((await write(fake.fetcher, { expectedHash: hash }, '/submit')).status).toBe(200);
  expect((await write(fake.fetcher, { expectedHash: hash, reason: 'Checked' }, '/approve')).status).toBe(200);
});

it('prevents competing initial choices across independent apps', async () => {
  const fake = fixture('select');
  Object.assign(fake.page.properties, { 'Website Visibility': { select: null } });
  let resume!: () => void, notify!: () => void;
  const paused = new Promise<void>(resolve => { notify = resolve; });
  const gate = new Promise<void>(resolve => { resume = resolve; });
  const first = write(async (url, init) => {
    if (init?.method === 'PATCH') { notify(); await gate; }
    return fake.fetcher(url, init);
  }, { fields, websiteVisibility: 'Unlisted' });
  await paused;
  const second = await write(fake.fetcher, { fields, websiteVisibility: 'Public' });
  resume();
  expect((await first).status).toBe(200);
  expect(second.status).toBe(409);
  expect(fake.transitions).toHaveLength(1);
  expect(fake.page.properties['Website Visibility'].select.name).toBe('Unlisted');
});

it.each([429, 502])('releases only a definitely rejected initial PATCH (%s)', async status => {
  const fake = fixture('select');
  Object.assign(fake.page.properties, { 'Website Visibility': { select: null } });
  const result = await write(async (url, init) => init?.method === 'PATCH'
    ? new Response(null, { status }) : fake.fetcher(url, init), { fields, websiteVisibility: 'Public' });
  expect(result.status).toBe(502);
  const retry = await write(fake.fetcher, { fields, websiteVisibility: 'Unlisted' });
  expect(retry.status).toBe(status === 429 ? 200 : 409);
  expect(fake.transitions).toHaveLength(status === 429 ? 1 : 0);
});

it('blocks missing log configuration without calling Notion', async () => {
  const fetcher = vi.fn<typeof fetch>();
  const result = await save(fetcher, { ...baseEnv, NOTION_EDIT_LOG_DATA_SOURCE_ID: ' ' });
  expect(result.status).toBe(503);
  expect(await result.text()).toMatch(/edit log.*not configured/i);
  expect(fetcher).not.toHaveBeenCalled();
});

it.each([[404, /not found or not shared/i], [403, /permission/i], [400, /schema/i], [200, /check failed/i]] as const)(
  'fails closed on edit log query %i', async (status, reason) => {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(Response.json({ message: 'private' }, { status }));
    const result = await save(fetcher);
    const text = await result.text();
    expect(result.status).toBe(502);
    expect(text).toMatch(/edit log/i);
    expect(text).toMatch(reason);
    expect(text).not.toContain('private');
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(String(fetcher.mock.calls[0][0])).toMatch(/log-ds\/query$/);
  });

it('replays completed writes without touching the Resource', async () => {
  const fetcher = vi.fn<typeof fetch>().mockResolvedValue(Response.json({ results: [{ id: 'log' }] }));
  expect(await (await save(fetcher)).json()).toEqual({ replayed: true, refreshRequired: true });
  expect(fetcher).toHaveBeenCalledTimes(1);
});

function fixture(type = 'status', logStatus = 200, patchStatus = 200) {
  baseEnv.VISIBILITY_CLAIMS = claims();
  const schema = { properties: {
  Name: { type: 'title' }, 'English Title': { type: 'rich_text' }, Summary: { type: 'rich_text' },
  'Website Description': { type: 'rich_text' }, Keywords: { type: 'rich_text' }, Tags: { type: 'multi_select' },
  'Website Body Markdown': { type: 'rich_text' }, 'Review Status': { type }, 'Website Visibility': { type: 'select' },
  'Submitted Hash': { type: 'rich_text' }, 'Submitted By Email': { type: 'email' }, 'Submitted At': { type: 'date' },
  'Website Path': { type: 'rich_text' }, 'Website Slug': { type: 'rich_text' },
  Featured: { type: 'checkbox' }, 'Display Order': { type: 'number' },
} };
  const page = { id: 'page-1', parent: { data_source_id: 'resource-ds' }, properties: {
    'Review Status': { [type]: null }, 'Website Visibility': { select: { name: 'Public' } },
  } };
  const transitions: unknown[] = [];
  const logs: any[] = [];
  const fetcher: typeof fetch = async (url, init) => {
    const body = JSON.parse(String(init?.body ?? '{}'));
    if (String(url).endsWith('/log-ds/query')) return Response.json({ results: [] });
    if (String(url).endsWith('/resource-ds')) return Response.json(schema);
    if (String(url).endsWith('/pages')) {
      logs.push(body);
      return Response.json({ id: 'log', message: 'private' }, { status: logStatus });
    }
    if (init?.method === 'PATCH') {
      if (patchStatus !== 200) return Response.json({ message: 'private' }, { status: patchStatus });
      if (body.properties['Review Status']) transitions.push(body.properties['Review Status']);
      Object.assign(page.properties, body.properties);
    }
    return Response.json(page);
  };
  return { fetcher, transitions, logs, page };
}

it('binds memory and durable retries to the body, even after a lost response', async () => {
  const fake = fixture();
  const fetcher: typeof fetch = async (url, init) => {
    if (!String(url).endsWith('/log-ds/query')) return fake.fetcher(url, init);
    const [key, actor, action, resource] = JSON.parse(String(init?.body)).filter.and;
    expect([actor.email.equals, action.title.equals, resource.relation.contains]).toEqual(['editor@example.com', 'saved', 'page-1']);
    return Response.json({ results: fake.logs.filter(log => log.properties['Idempotency Key'].rich_text[0].text.content === key.rich_text.equals) });
  };
  const app = createApp({ fetcher });
  const write = (summary: string) => app.fetch(new Request(`${baseEnv.APP_ORIGIN}/api/resources/page-1`, {
    method: 'PATCH', headers, body: JSON.stringify({ fields: { ...fields, summary } }),
  }), baseEnv);
  expect((await write('')).status).toBe(200);
  expect(await (await write('new')).json()).toMatchObject({ fields: { summary: 'new' } });
  expect(await (await save(fetcher)).json()).toEqual({ replayed: true, refreshRequired: true });
  expect(await (await save(fetcher, baseEnv, { ...fields, summary: 'latest' })).json()).toMatchObject({ fields: { summary: 'latest' } });
  expect(fake.logs).toHaveLength(3);
});

it('distinguishes denied Resource writes from a failed audit after mutation', async () => {
  const denied = fixture('status', 200, 403);
  expect(await (await save(denied.fetcher)).text()).toMatch(/Resource.*permission/i);
  expect(denied.logs).toHaveLength(0);
  const partial = fixture('status', 403);
  const result = await save(partial.fetcher);
  expect(result.status).toBe(502);
  expect(await result.text()).toMatch(/edit log.*permission.*refresh/i);
  expect(partial.logs[0].parent).toEqual({ type: 'data_source_id', data_source_id: 'log-ds' });
});

it.each(['status', 'select'])('uses %s for save, review, locks, terminal states and rollback', async type => {
  for (const action of ['changes', 'approve', 'unpublish', 'rollback']) {
    const { fetcher, transitions, page } = fixture(type);
    const result = await save(fetcher);
    expect(result.status).toBe(200);
    const { hash } = await result.json() as { hash: string };
    const input = { id: 'page-1', env: baseEnv, fetcher, expectedHash: hash };
    await submitResource({ ...input, actor: { role: 'editor', email: 'editor@example.com' } });
    const review = { ...input, actor: { role: 'approver' as const, email: 'other@example.com' }, reason: 'ok' };
    const states = ['Under Review'];
    if (action === 'changes') {
      await requestChanges({ ...review, comment: 'revise' });
      states.push('Changes Requested');
    } else {
      states.push('Approval in Progress');
      if (action === 'rollback') {
        const race: typeof fetch = async (url, init) => {
          if (transitions.length === 2) Object.assign(page.properties, { Summary: { rich_text: [{ plain_text: 'changed' }] } });
          return fetcher(url, init);
        };
        await expect(approveResource({ ...review, fetcher: race })).rejects.toThrow(/changed during approval/);
        states.push('Under Review');
      } else if (action === 'approve') {
        await approveResource(review);
        states.push('Approved');
      } else {
        await approveUnpublish(review);
        states.push('Approved for Unpublishing');
      }
    }
    expect(transitions).toEqual(states.map(name => ({ [type]: { name } })));
  }
});

it.each([
  { 'Submitted Hash': { rich_text: [{ plain_text: 'old' }] } },
  { 'Submitted By Email': { email: 'old@example.com' } },
  { 'Submitted At': { date: { start: '2026-12-01' } } },
  { 'Review Status': { status: { name: 'Approved' } } },
  { Summary: { rich_text: [{ plain_text: 'old' }] } },
  { Summary: undefined },
])('warns without logging when readback disagrees: %j', async stale => {
  const fake = fixture();
  const result = await save(async (url, init) => {
    if (fake.transitions.length) Object.assign(fake.page.properties, stale);
    return fake.fetcher(url, init);
  });
  expect(result.status).toBe(409);
  expect(await result.text()).toMatch(/readback.*refresh/i);
  expect(fake.logs).toHaveLength(0);
});

it.each(['PATCH', 'readback'])('warns after an uncertain %s', async stage => {
  const fake = fixture();
  const result = await save(async (url, init) => {
    if (stage === 'PATCH' ? init?.method === 'PATCH' : fake.transitions.length) throw new Error('private');
    return fake.fetcher(url, init);
  });
  expect(result.status).toBe(502);
  expect(await result.text()).toMatch(/may already.*refresh/i);
  expect(fake.logs).toHaveLength(0);
});

it('rejects unsupported Review Status before mutation', async () => {
  const fake = fixture('rich_text');
  expect((await save(fake.fetcher)).status).toBe(409);
  expect(fake.transitions).toEqual([]);
});

it('round-trips reordered JSON keys, tags and independently UTF-8 encoded Markdown chunks', async () => {
  const fake = fixture();
  const websiteBodyMarkdown = 'ā'.repeat(1899) + '🌿 & 50%';
  const result = await save(fake.fetcher, baseEnv, { ...Object.fromEntries(Object.entries(fields).reverse()), websiteBodyMarkdown });
  expect(result.status).toBe(200);
  const props = fake.page.properties as any;
  expect(props.Tags).toEqual({ multi_select: [{ name: 'Reo' }] });
  const chunks = props['Website Body Markdown'].rich_text;
  expect(chunks.map((part: any) => new TextDecoder().decode(new TextEncoder().encode(part.text.content))).join('')).toBe(websiteBodyMarkdown);
  expect(fake.logs[0].properties['Idempotency Key'].rich_text[0].text.content).toMatch(/^[a-f0-9]{64}$/);
});

it.each(['&#1114112;', '&#x110000;', '&#999999999999999999999999;'])('rejects invalid entity %s before mutation', async websiteBodyMarkdown => {
  const fake = fixture();
  const result = await save(fake.fetcher, baseEnv, { ...fields, websiteBodyMarkdown });
  expect(result.status).toBe(400);
  expect(await result.json()).toEqual({ error: 'Invalid Website Body Markdown entity' });
  expect(fake.transitions).toEqual([]);
});

it.each([null, { ...fields, tags: [123] }, { ...fields, tags: ['a,b'] }, { ...fields, summary: [] },
  { ...fields, websiteBodyMarkdown: '50% [link](javascript%3Aalert)' }])('rejects malformed fields before any patch', async values => {
  const fake = fixture();
  expect((await save(fake.fetcher, baseEnv, values)).status).toBe(400);
  expect(fake.transitions).toEqual([]);
});
