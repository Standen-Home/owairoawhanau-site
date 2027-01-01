import { env as bindings } from 'cloudflare:workers';
import { expect, it } from 'vitest';
import { catalogHash } from '../src/catalog-fields';
import { createApp } from '../src/app';
import { groups, songs } from '../src/catalog';
import type { Env } from '../src/types';

const origin = 'https://editor.example.org';
const env: Env = {
  APP_ORIGIN: origin, ACCESS_AUD: '', ACCESS_TEAM_DOMAIN: '', LOCAL_TEST_BYPASS: 'true', ENVIRONMENT: 'test',
  ROLE_CONFIG_JSON: JSON.stringify({ admin: ['a@example.org','b@example.org'], approver: ['other@example.org'], editor: ['reader@example.org'] }),
  PUBLIC_SITE_BASE_URL: '', NOTION_API_TOKEN: 'test', NOTION_VERSION: '2026-03-11',
  NOTION_RESOURCE_DATA_SOURCE_ID: 'resources', NOTION_EDIT_LOG_DATA_SOURCE_ID: 'logs',
  VISIBILITY_CLAIMS: (bindings as unknown as Env).VISIBILITY_CLAIMS,
  GITHUB_OWNER: 'owner', GITHUB_REPO: 'repo', GITHUB_TOKEN: 'test', GITHUB_WORKFLOW: 'wrong.yml',
};
const rich = () => ({ rich_text: [] });
function fixture(source = groups) {
  const id = crypto.randomUUID();
  const props: any = { Name: { title: [{ plain_text: 'Old' }] }, Public: { checkbox: true },
    Description: rich(), 'Website Description': rich(), 'Editor State': rich(), 'Editor Proposal': rich(),
    'Submitted Hash': rich(), 'Submitted At': { date: null }, 'Submitted By Email': { email: null } };
  const page = { id, parent: { data_source_id: source }, properties: props };
  const versions: any[] = [];
  const pending: any[] = [], logs: any[] = [], patches: any[] = [], calls: string[] = [];
  const flags = { cursorFault: '', logStatus: 0, patchStatus: 0, drop: false, failDispatch: true, dropLog: false, lostCreate: false, brokenScan:false };
  const multi = (...names: string[]) => ({ type: 'multi_select', multi_select: { options: names.map(name => ({ name, color: 'red' })) } });
  const schema = { Category: multi('Z', 'A'), Tags: multi('One', 'Two') };
  const fetcher: typeof fetch = async (url, init) => {
    const path = new URL(String(url)).pathname;
    calls.push(path);
    const body = JSON.parse(String(init?.body ?? '{}'));
    if (path === `/v1/pages/${id}`) {
      if (init?.method === 'PATCH') {
        patches.push(body.properties);
        if (flags.patchStatus) return new Response(null, { status: flags.patchStatus });
        if (!flags.drop) Object.assign(props, body.properties);
      }
      return Response.json(page);
    }
    if (path === '/v1/data_sources/logs/query') {
      expect(body.filter.property).toBe('Catalog ID');
      const target = body.filter.rich_text.equals;
      const filtered = logs.filter(row => row.properties['Catalog ID'].rich_text[0].text.content === target);
      if (flags.cursorFault) return Response.json({ results: [], has_more: true,
        next_cursor: flags.cursorFault === 'missing' ? null : 'loop' });
      const start = Number(body.start_cursor ?? 0);
      const end = start + 100;
      return Response.json({ results: filtered.slice(start, end), has_more: end < filtered.length,
        next_cursor: end < filtered.length ? String(end) : null });
    }
    if (path === `/v1/data_sources/${songs}/query`) {
      if (body.filter || body.start_cursor) return Response.json({ results: versions, has_more: false });
      return Response.json({ results: [page], has_more: true, next_cursor: flags.brokenScan ? null : 'next' });
    }
    const version = versions.find(v => path === `/v1/pages/${v.id}`);
    if (version) {
      if (init?.method === 'PATCH') Object.assign(version.properties, body.properties);
      return Response.json(version);
    }
    if (path === '/v1/pages' && body.parent.data_source_id === songs) {
      const row = { ...body, id: crypto.randomUUID(), properties: {
        'Submitted Hash': rich(), 'Submitted At': { date: null }, 'Submitted By Email': { email: null },
        'Display Order': { number: null }, Tags: { multi_select: [] }, Category: { multi_select: [] },
        Featured: { checkbox: false }, Groups: { relation: [] }, Public: { checkbox: false },
        ...Object.fromEntries(['Audio','Video','PDF','Image'].map(k => [k + ' URL', { url: null }])), ...body.properties } };
      versions.push(row);
      if (flags.lostCreate) return new Response(null, { status: 503 });
      return Response.json(row);
    }
    if (path === '/v1/pages') {
      if (flags.logStatus) return new Response(null, { status: flags.logStatus });
      const row = { ...body, id: crypto.randomUUID() };
      if (flags.dropLog) pending.push(row);
      else logs.unshift(row);
      return Response.json(row);
    }
    if (path === `/v1/data_sources/${songs}`) return Response.json({ properties: schema });
    if (path === `/v1/data_sources/${groups}`) return Response.json({ properties: { 'Editor State': { type: 'rich_text', id: 'state' } } });
    if (path === `/v1/data_sources/${groups}/query`) return Response.json({ results: [], has_more: false });
    if (path === '/repos/owner/repo/actions/workflows/import-notion-waiata.yml/dispatches') {
      return new Response(null, { status: flags.failDispatch ? 503 : 204 });
    }
    const log = logs.find(row => path === `/v1/pages/${row.id}`);
    if (log) return Response.json(log);
    throw new Error('Unexpected path ' + path);
  };
  async function request(body?: any, user = 'a', from = origin, target: string = id) {
    props['Editor Baseline'] ??= { rich_text: [{ plain_text: await catalogHash(page, source === songs ? props['Record Type'].select.name : 'Group') }] };
    const response = await createApp({ fetcher }).fetch(new Request(`${origin}/api/catalog/${target}`, {
      method: body ? 'POST' : 'GET', body: JSON.stringify(body),
      headers: { Origin: from, 'X-Local-Test-Email': user + '@example.org', 'Content-Type': 'application/json' },
    }), env);
    return { code: response.status, ...await response.json<any>() };
  }
  return { id, props, page, pending, logs, patches, calls, request, flags, schema, versions };
}

it.each(['reader', 'other'])('returns only current read-only content for %s', async user => {
  const f = fixture();
  expect((await f.request({}, user)).code).toBe(403);
  expect(f.calls).toEqual([]);
  const data = await f.request(undefined, user);
  expect((await f.request(save(await f.request()), user)).code).toBe(403);
  expect(f.patches).toHaveLength(0);
  expect(data.code).toBe(200);
  expect(Object.keys(data).sort()).toEqual(['code', 'fields', 'groups', 'id', 'kind', 'name', 'status', 'visibility']);
});

it('guards detail and writes before any upstream call and checks the fixed source', async () => {
  const f = fixture('resources');
  expect((await f.request(undefined, 'unknown')).code).toBe(403);
  expect((await f.request({}, 'other')).code).toBe(403);
  expect((await f.request({}, 'a', 'https://elsewhere.org')).code).toBe(403);
  expect((await f.request(undefined, 'a', origin, 'bad')).code).toBe(400);
  expect(f.calls).toEqual([]);
  expect((await f.request()).code).toBe(404);
});

it('blocks catalog drift outside the approval flow', async () => {
  const f = fixture();
  f.props['Editor Baseline'] = { rich_text: [{ plain_text: 'different' }] };
  expect((await f.request()).code).toBe(409);
});

it('reads only editable fields and a stable revision', async () => {
  const f = fixture();
  const first = await f.request();
  expect(first).toMatchObject({ code: 200, kind: 'Group', status: 'Current', name: 'Old', history: [], visibility: 'Public' });
  expect(first.fields).toEqual({ Name: 'Old', Description: '', 'Website Description': '', 'Image URL': '' });
  expect(first.current).toEqual(first.fields);
  expect((await f.request()).revision).toEqual(first.revision);
});

it.each([400, 429])('audit recovery: preserves log rejection %i and retries only the insert', async status => {
  const f = fixture();
  const body = save(await f.request());
  f.flags.logStatus = status;
  expect((await f.request(body)).code).toBe(status);
  f.flags.logStatus = 0;
  expect((await f.request(body)).code).toBe(200);
  expect(f.patches).toHaveLength(1);
  expect(f.logs).toHaveLength(1);
  expect(f.calls.filter(path => path === '/v1/pages')).toHaveLength(2);
});

it('reopens a rejected audit for the same admin only, without the original body or key', async () => {
  const f = fixture();
  f.flags.logStatus = 429;
  expect((await f.request({ ...save(await f.request()), comment: 'Tōpū' })).code).toBe(429);
  f.flags.logStatus = 0;
  const reopened = await f.request();
  expect(reopened.recovery).toBeTruthy();
  expect((await f.request(undefined, 'b')).recovery).toBeUndefined();
  expect(f.logs).toHaveLength(0);
  const recover = { action: 'recover', recovery: reopened.recovery, key: crypto.randomUUID() };
  expect((await f.request(recover, 'b')).code).toBe(409);
  expect((await f.request(save(reopened))).code).toBe(409);
  const result = await f.request(recover);
  expect(result.history[0]).toMatchObject({ action: 'catalog save', comment: 'Tōpū' });
  expect((await f.request(recover)).code).toBe(409);
  expect(f.patches).toHaveLength(1);
  expect(f.logs).toHaveLength(1);
  expect((await f.request(op(result, 'submit'))).code).toBe(200);
});

it('reopens an uncertain audit in verify-only mode until the matching log appears', async () => {
  const f = fixture();
  f.flags.dropLog = true;
  expect((await f.request(save(await f.request()))).code).toBe(409);
  const recover = { action: 'recover', recovery: (await f.request()).recovery };
  expect((await f.request(recover)).code).toBe(409);
  expect((await f.request(save(await f.request()))).code).toBe(409);
  f.logs.push(f.pending[0]);
  expect((await f.request(recover)).code).toBe(200);
  expect(f.calls.filter(path => path === '/v1/pages')).toHaveLength(1);
  expect(f.patches).toHaveLength(1);
});

function op(record: any, action: string, comment = '') {
  return { action, revision: record.revision, comment, key: crypto.randomUUID() };
}
function save(record: any, fields = { Name: 'New' }) {
  return { ...op(record, 'save'), fields };
}

it.each([400, 429, 408, 503])('releases only definitively rejected PATCH claims (%i)', async status => {
  const f = fixture();
  const body = save(await f.request());
  f.flags.patchStatus = status;
  expect((await f.request(body)).code).toBeGreaterThanOrEqual(500);
  f.flags.patchStatus = 0;
  const rejected = status === 400 || status === 429;
  expect((await f.request(body)).code).toBe(rejected ? 200 : 409);
  expect(f.patches).toHaveLength(rejected ? 2 : 1);
});

it('finds approval and replay keys behind multiple pages of retries', async () => {
  const f = fixture();
  const approve = op(await submit(f), 'approve', 'Checked');
  const approved = await f.request(approve);
  await f.request(op(approved, 'retry'));
  f.logs.unshift(...Array(200).fill(f.logs[0]));
  expect((await f.request(approve)).history).toHaveLength(204);
  expect((await f.request(op(approved, 'retry'))).history).toHaveLength(205);
  expect(f.patches).toHaveLength(3);
});

it.each(['missing', 'repeated'])('fails closed on %s history cursor', async fault => {
  const f = fixture();
  const body = save(await f.request());
  f.flags.cursorFault = fault;
  expect((await f.request(body)).code).toBe(409);
  expect(f.patches).toHaveLength(0);
});

it('reconciles a late PATCH only on exact replay after the expected revision appears', async () => {
  const f = fixture();
  const body = save(await f.request());
  f.flags.drop = true;
  expect((await f.request(body)).code).toBe(409);
  expect((await f.request(body)).code).toBe(409);
  Object.assign(f.props, f.patches[0]);
  f.flags.drop = false;
  expect((await f.request(body, 'b')).code).toBe(409);
  expect((await f.request({ ...body, comment: 'different' })).code).toBe(409);
  const draft = await f.request(body);
  expect(draft.status).toBe('Draft');
  expect(f.patches).toHaveLength(1);
  expect(f.logs).toHaveLength(1);
  expect((await f.request(op(draft, 'submit'))).code).toBe(200);
});

it('requires a matching late audit without issuing another insert or PATCH', async () => {
  const f = fixture();
  const body = save(await f.request());
  f.flags.dropLog = true;
  expect((await f.request(body)).code).toBe(409);
  expect((await f.request(body)).code).toBe(409);
  f.logs.push(f.pending[0]);
  expect((await f.request(body)).code).toBe(200);
  expect(f.calls.filter(path => path === '/v1/pages')).toHaveLength(1);
  expect(f.patches).toHaveLength(1);
});

it('serializes competing admins and verifies a separate draft with authenticated history', async () => {
  const f = fixture();
  const initial = await f.request();
  const body = save(initial);
  const results = await Promise.all([f.request(body), f.request(save(initial), 'b')]);
  expect(results.map(r => r.code).sort()).toEqual([200,409]);
  const draft = results.find(r => r.code === 200);
  expect(draft).toMatchObject({ status: 'Draft', fields: { Name: 'New' }, current: { Name: 'Old' } });
  expect(Object.keys(f.patches[0]).sort()).toEqual(['Editor Proposal','Editor State']);
  expect(f.logs).toHaveLength(1);
  expect(draft.history[0].actor).toBe(results[0] === draft ? 'a@example.org' : 'b@example.org');
  if (results[0] === draft) expect((await f.request(body)).revision).toEqual(draft.revision);
  expect((await f.request(save(initial))).code).toBe(409);
  expect(f.patches).toHaveLength(1);
});

it('fails closed on missing readback of draft or audit', async () => {
  for (const flag of ['drop','dropLog'] as const) {
    const f = fixture();
    f.flags[flag] = true;
    expect((await f.request(save(await f.request()))).code).toBeGreaterThanOrEqual(409);
    expect(f.patches).toHaveLength(1);
  }
});

async function submit(f: ReturnType<typeof fixture>) {
  const draft = await f.request(save(await f.request()));
  const submitted = await f.request(op(draft, 'submit'));
  expect(submitted).toMatchObject({ status: 'Submitted', submittedBy: 'a@example.org', current: { Name: 'Old' } });
  return submitted;
}

it('keeps changes separate and invalidates submission on resave', async () => {
  const f = fixture();
  const submitted = await submit(f);
  expect((await f.request(op(submitted, 'changes'))).code).toBe(400);
  const changes = await f.request(op(submitted, 'changes', 'Please revise'), 'b');
  expect(changes).toMatchObject({ status: 'Changes Requested', current: { Name: 'Old' }, fields: { Name: 'New' } });
  expect((await f.request(op(changes, 'approve'), 'b')).code).toBe(409);
  const updated = await f.request(save(changes));
  expect(updated.status).toBe('Draft');
  expect(f.patches.every(p => !p.Name && !p['Submitted Hash'])).toBe(true);
});

it('requires a reason for self approval, verifies canonical update and retries only the approved hash', async () => {
  const f = fixture();
  const submitted = await submit(f);
  expect((await f.request(op(submitted, 'approve', ' '))).code).toBe(400);
  const result = await f.request(op(submitted, 'approve', 'Verified with author'));
  expect(result).toMatchObject({ status: 'Approved', current: { Name: 'New' }, publication: { dispatched: false } });
  expect(result.history[0].comment).toBe('Verified with author');
  expect(Object.keys(f.patches.at(-1)).sort()).toEqual(['Editor Proposal','Editor State','Name','Submitted At','Submitted By Email','Submitted Hash']);
  expect(f.props['Editor Proposal'].rich_text).toEqual([]);
  f.flags.failDispatch = false;
  const retry = op(result, 'retry');
  expect((await f.request(retry)).publication.dispatched).toBe(true);
  await f.request(retry);
  f.props.Public.checkbox = false;
  expect((await f.request()).code).toBe(409);
  expect((await f.request(op(result, 'retry'))).code).toBe(409);
  expect(f.calls.filter(path => path.endsWith('import-notion-waiata.yml/dispatches'))).toHaveLength(2);
});

it('rejects tampered submission and canonical drift even after reopening', async () => {
  const f = fixture();
  const original = await submit(f);
  f.props.Description.rich_text.push({ plain_text: 'External' });
  expect((await f.request()).code).toBe(409);
  expect((await f.request(op(original, 'approve'), 'b')).code).toBe(409);
  f.props.Description = rich();
  f.logs.length = 0;
  expect((await f.request(op(await f.request(), 'approve'), 'b')).code).toBe(409);
  expect(f.patches).toHaveLength(2);
});

it('exposes fresh options through replay and approval, validating order against schema', async () => {
  const f = songFixture('Waiata');
  const options = { Category: ['Z', 'A'], Tags: ['One', 'Two'] };
  const record = await f.request(undefined, 'reader');
  expect(record.options).toEqual(options);
  const fields = { Category: ['A', 'Z'], Tags: ['Two', 'One'] };
  const body = { ...op(record, 'save'), fields };
  expect((await f.request({ ...body, fields: { Tags: ['New'] } }, 'reader')).code).toBe(400);
  const draft = await f.request(body, 'reader');
  const replay = await f.request(body, 'reader');
  const submitted = await f.request(op(draft, 'submit'), 'reader');
  const approve = op(submitted, 'approve');
  const removed = f.schema.Tags.multi_select.options.pop()!;
  expect((await f.request(approve)).code).toBe(400);
  expect(f.patches).toHaveLength(2);
  f.schema.Tags.multi_select.options.push(removed);
  const approved = await f.request(approve);
  for (const response of [draft, replay, submitted, approved, await f.request()]) {
    expect(response.options).toEqual(options);
    expect(response.fields).toMatchObject(fields);
  }
  expect(approved.current).toMatchObject(fields);
  expect(f.props.Tags.multi_select).toEqual([{ name: 'Two' }, { name: 'One' }]);
  expect(f.props['Submitted Hash'].rich_text[0].text.content).toBe(await catalogHash(f.page, 'Waiata'));
});

it.each(['Category', 'Tags'] as const)('allows correction when a proposed %s option is deleted after submission', async field => {
  const f = songFixture('Waiata');
  const options = f.schema[field].multi_select.options;
  const fields = { [field]: [options[1].name] };
  const draft = await f.request({ ...op(await f.request(), 'save'), fields }, 'reader');
  const submitted = await f.request(op(draft, 'submit'), 'reader');
  expect(submitted.status).toBe('Submitted');
  options.pop();
  expect((await f.request(op(submitted, 'approve'))).code).toBe(400);
  expect(f.patches).toHaveLength(2);

  const comment = 'Replace the removed option';
  const returned = await f.request(op(submitted, 'changes', comment));
  expect(returned).toMatchObject({ code: 200, status: 'Changes Requested', fields });
  expect(returned.history[0]).toMatchObject({ action: 'catalog changes', actor: 'a@example.org', comment });
  expect(f.patches[2]).not.toHaveProperty(field);
  const corrected = { [field]: [options[0].name] };
  const revised = await f.request({ ...op(returned, 'save'), fields: corrected }, 'reader');
  expect(revised.status).toBe('Draft');
  expect(await f.request(op(revised, 'submit'), 'reader')).toMatchObject({ status: 'Submitted', fields: corrected });
});

it('fails closed on unsafe schema options and preserves options on audit recovery', async () => {
  const f = songFixture('Waiata');
  const record = await f.request(undefined, 'reader');
  const body = { ...op(record, 'save'), fields: { Tags: ['Two'] } };
  f.schema.Tags.multi_select.options.push({ name: '<script>', color: 'red' });
  expect((await f.request(body, 'reader')).code).toBe(409);
  expect(f.patches).toHaveLength(0);
  f.schema.Tags.multi_select.options.pop();
  f.flags.logStatus = 429;
  expect((await f.request(body, 'reader')).code).toBe(429);
  f.flags.logStatus = 0;
  const { recovery } = await f.request(undefined, 'reader');
  const recovered = await f.request({ action: 'recover', recovery }, 'reader');
  expect(recovered.options).toEqual(record.options);
  expect(recovered.fields.Tags).toEqual(['Two']);
  expect(recovered).not.toHaveProperty('history');
  expect(f.patches).toHaveLength(1);
});

it('round trips Version media and practice notice through independent approval', async () => {
  const f = songFixture('Version');
  const fields = { Notes: 'Notes', 'Private Message': 'Practice only', 'Video File': '/video.mp4',
    'Video URL': 'https://example.org/watch', 'Audio URL': '/audio.mp3', 'Image URL': '/cover.png', 'PDF URL': '/sheet.pdf' };
  const draft = await f.request({ ...op(await f.request(), 'save'), fields }, 'other');
  const submitted = await f.request(op(draft, 'submit'), 'other');
  expect(submitted.current['Private Message']).toBe('');
  const approved = await f.request(op(submitted, 'approve'));
  expect(approved.current).toMatchObject(fields);
  expect(approved.visibility).toBe('Unlisted');
  expect((await f.request()).fields).toMatchObject(fields);
});

it('keeps legacy Group drafts and limits image access to admins', async () => {
  const f = fixture();
  f.props['Image URL'] = { url: '/existing.png' };
  const fields = { Name: 'Legacy', Description: '', 'Website Description': '' };
  f.props['Editor State'] = { rich_text: [{ plain_text: 'Draft' }] };
  f.props['Editor Proposal'] = { rich_text: [{ plain_text: JSON.stringify({ fields, token: 'old', base: await catalogHash(f.page, 'Group') }) }] };
  const record = await f.request();
  expect(record.fields).toEqual({ ...fields, 'Image URL': '/existing.png' });
  expect((await f.request(undefined, 'reader')).fields).not.toHaveProperty('Image URL');
  const draft = await f.request({ ...op(record, 'save'), fields: { 'Image URL': '/new.png' } });
  const approved = await f.request(op(await f.request(op(draft, 'submit')), 'approve'), 'b');
  expect(approved.current['Image URL']).toBe('/new.png');
  expect(approved.current.Name).toBe('Legacy');
});

it.each([
  ['Draft','good','Ready','hidden',' ',409], ['Public','good','Ready','hidden','',409],
  ['Unlisted','good','Ready','hidden','Reviewed',200], ['Draft','tōpū-1','Needs group review','hidden','Reviewed',200],
  ['Draft','../bad','Ready','','Reviewed',409], ['Draft','','Ready','','Reviewed',409],
  ['Draft','good','Under Review','','Reviewed',409],
] as const)('checks Version release %s %s %s fallback=%s kupu=%s', async (visibility, slug, status, fallback, Kupu, code) => {
  const f = songFixture('Version');
  f.props['Website Visibility'].select.name = visibility;
  f.props['Review Status'].select.name = status;
  f.props['Version Slug'] = { rich_text: [{ plain_text: slug }] };
  f.props['Website Body Markdown'] = { rich_text: [{ plain_text: fallback }] };
  f.props.Kupu.rich_text.push({ plain_text: 'Original' });
  const parent = songFixture('Waiata').page;
  parent.id = f.props['Parent Waiata'].relation[0].id;
  parent.properties['Editor Baseline'] = { rich_text: [{ plain_text: await catalogHash(parent, 'Waiata') }] };
  f.versions.push(parent);
  const saved = await f.request({ ...op(await f.request(), 'save'), fields: { Kupu } }, 'reader');
  const review = await f.request(op(saved,'submit'), 'reader');
  expect(review.status).toBe('Submitted');
  const result = await f.request({ ...op(review,'approve'), visibility: visibility === 'Draft' ? 'Unlisted' : undefined });
  expect(result.code).toBe(code);
  expect(JSON.stringify(result)).not.toContain('hidden');
  expect(f.patches).toHaveLength(code === 200 ? 3 : 2);
  expect(f.calls.some(path => path.endsWith('dispatches'))).toBe(code === 200);
  expect(f.props['Website Body Markdown'].rich_text[0].plain_text).toBe(fallback);
});

it('reports pending publication after approval history recovery without rewriting the Version', async () => {
  const f = songFixture('Version');
  const saved = await f.request({ ...op(await f.request(), 'save'), fields: { Kupu: 'Reviewed' } }, 'reader');
  const review = await f.request(op(saved, 'submit'), 'reader');
  f.flags.logStatus = 400;
  await f.request(op(review, 'approve'));
  f.flags.logStatus = 0;
  const { recovery } = await f.request();
  expect(recovery).toBeTruthy();
  const result = await f.request({ action:'recover', recovery });
  expect(result).toMatchObject({ code:200, status:'Approved', action:'approve', message:expect.stringContaining('Retry publish') });
  expect(f.patches).toHaveLength(3);
  expect(f.calls.some(path => path.endsWith('dispatches'))).toBe(false);
});

it('requires explicit admin Unlisted approval to release a Draft Version without content changes', async () => {
  const f = songFixture('Version');
  f.props['Website Visibility'].select.name = 'Draft';
  const saved = await f.request({ ...op(await f.request(), 'save'), fields: {} }, 'reader');
  const review = await f.request(op(saved, 'submit'), 'reader');
  expect(review.status).toBe('Submitted');
  const approve = op(review, 'approve');
  expect((await f.request(approve)).code).toBe(400);
  expect((await f.request({ ...approve, visibility: 'Public' })).code).toBe(400);
  const release = { ...approve, visibility: 'Unlisted' };
  expect((await f.request(release, 'other')).code).toBe(403);
  const parent = songFixture('Waiata').page;
  parent.id = f.props['Parent Waiata'].relation[0].id;
  f.versions.push(parent);
  for (const [visibility, status] of [['Draft','Ready'], ['Public','Under Review'], ['Unknown','Ready']]) {
    parent.properties['Website Visibility'].select.name = visibility;
    parent.properties['Review Status'].select.name = status;
    parent.properties['Editor Baseline'] = { rich_text: [{ plain_text: await catalogHash(parent, 'Waiata') }] };
    expect((await f.request(release)).code).toBe(409);
    expect(f.patches).toHaveLength(2);
    expect(f.calls.some(path => path.endsWith('dispatches'))).toBe(false);
  }
  parent.properties['Website Visibility'].select.name = 'Public';
  expect((await f.request(release)).code).toBe(409); // stale baseline
  parent.properties['Editor Baseline'] = { rich_text: [{ plain_text: await catalogHash(parent, 'Waiata') }] };
  expect(await f.request(release)).toMatchObject({ status: 'Approved', visibility: 'Unlisted' });
  expect(f.props['Submitted Hash'].rich_text[0].text.content).toBe(await catalogHash(f.page, 'Version'));
});

it.each(['reader','other','a'])('creates one verified nonpublic Version from main for %s', async user => {
  const f = songFixture('Waiata');
  const { revision } = await f.request(undefined, user);
  const create = { action: 'create', key: crypto.randomUUID(), revision, versionName: 'Tōpū 1' };
  const result = await f.request(create, user);
  expect(result.code).toBe(200);
  const row = f.versions[0];
  expect(result).toEqual({ code: 200, action: 'create', id: row.id });
  expect(row.parent).toEqual({ type: 'data_source_id', data_source_id: songs });
  expect(row.properties).toMatchObject({ 'Website Visibility': { select: { name: 'Draft' } },
    'Record Type': { select: { name: 'Version' } }, 'Default Version': { checkbox: false },
    'Parent Waiata': { relation: [{ id: f.id }] }, 'Review Status': { select: { name: 'Needs content review' } } });
  expect(row.properties['Version Slug'].rich_text[0].text.content).toMatch(/^topu-1(-[a-z0-9]+)*$/);
  expect(row.properties['Editor Baseline'].rich_text[0].text.content).toBe(await catalogHash(row, 'Version'));
  expect(await f.request(undefined, 'reader', origin, row.id)).toMatchObject({ initialChild: true, status: 'Draft', fields: { 'Version Name': 'Tōpū 1' } });
  expect(await f.request(create, user)).toEqual(result);
  expect(f.versions).toHaveLength(1);
  expect(f.logs).toHaveLength(1);
  expect(f.patches).toHaveLength(0);
});

it('archives only nondefault Versions with no pending work and retries unpublishing', async () => {
  const f = songFixture('Version');
  f.props['Website Visibility'].select.name = 'Public';
  f.props['Default Version'] = { checkbox: false };
  const archive = op(await f.request(), 'archive', 'Withdraw');
  expect((await f.request(archive, 'other')).code).toBe(403);
  expect((await f.request({ ...archive, comment: ' ' })).code).toBe(400);
  expect((await f.request(archive)).code).toBe(409);
  const sibling = structuredClone(f.page);
  sibling.id = crypto.randomUUID();
  sibling.properties['Default Version'].checkbox = true;
  sibling.properties['Editor Baseline'] = { rich_text: [{ plain_text: await catalogHash(sibling, 'Version') }] };
  f.versions.push(sibling);
  expect(await f.request(archive)).toMatchObject({ code: 200, action: 'archive', id: f.id, publication: { dispatched: false } });
  expect(await f.request(archive)).toMatchObject({ code: 200, action: 'archive', id: f.id, publication: { dispatched: null } });
  expect(f.patches).toHaveLength(1);
  expect(f.props['Website Visibility'].select.name).toBe('Draft');
  expect(f.props['Submitted Hash'].rich_text[0].text.content).toBe(await catalogHash(f.page, 'Version'));
  expect(f.calls.filter(path => path.endsWith('dispatches'))).toHaveLength(1);
  f.flags.failDispatch = false;
  expect((await f.request(op(await f.request(), 'retry'))).publication.dispatched).toBe(true);
});

it('reports failed unpublish dispatch after archive audit recovery without repeating the patch', async () => {
  const f = songFixture('Version');
  f.props['Default Version'] = { checkbox: false };
  f.flags.logStatus = 429;
  expect((await f.request(op(await f.request(), 'archive', 'Withdraw'))).code).toBe(429);
  f.flags.logStatus = 0;
  const { recovery } = await f.request();
  expect(await f.request({ action: 'recover', recovery, key: crypto.randomUUID() })).toMatchObject({
    code: 200, action: 'archive', id: f.id, publication: { dispatched: false } });
  expect(f.patches).toHaveLength(1);
  expect(f.calls.filter(path => path.endsWith('dispatches'))).toHaveLength(1);
});

it('protects default Versions and drafts from archive', async () => {
  for (const isDefault of [true, false]) {
    const f = songFixture('Version');
    f.props['Default Version'] = { checkbox: isDefault };
    const record = await f.request();
    const target = isDefault ? record : await f.request({ ...op(record, 'save'), fields: { Notes: 'Pending' } });
    expect((await f.request(op(target, 'archive', 'Withdraw'))).code).toBe(409);
    expect(f.patches).toHaveLength(isDefault ? 0 : 1);
  }
});

it('duplicates canonical content and bold ranges, never source proposals or publication controls', async () => {
  const f = songFixture('Version');
  f.props.Kupu.rich_text.push({ plain_text: 'Tōpū', annotations: { bold: true } });
  f.props['Audio URL'] = { url: '/track.mp3' };
  f.props['Default Version'] = { checkbox: true };
  const saved = await f.request({ ...op(await f.request(), 'save'), fields: { Kupu: 'Pending' } });
  const duplicate = { ...op(saved, 'duplicate'), versionName: 'Second' };
  expect((await f.request(duplicate, 'other')).code).toBe(200);
  const row = f.versions[0];
  expect(row.properties['Parent Waiata']).toEqual(f.props['Parent Waiata']);
  expect((await f.request(undefined, 'a', origin, row.id)).initialChild).toBe(true);
  expect(row.properties['Default Version'].checkbox).toBe(false);
  expect(row.properties['Website Visibility'].select.name).toBe('Draft');
  expect((await f.request(undefined, 'reader', origin, row.id)).fields).toMatchObject({ Kupu: '**Tōpū**', 'Audio URL': '/track.mp3' });
  expect((await f.request()).fields.Kupu).toBe('Pending');
});

it.each(['create','duplicate'])('requires two complete absence checks and actor confirmation for %s', async action => {
  const f = songFixture(action === 'create' ? 'Waiata' : 'Version');
  const body = { ...op(await f.request(),action), versionName:'Practice' };
  f.flags.lostCreate = true;
  expect((await f.request(body,'reader')).code).toBe(502);
  f.versions.pop(); // simulate no insert
  const { recovery } = await f.request(undefined,'reader');
  const recover = { action:'recover', recovery };
  const send = (data:any) => f.request(data,'reader');
  expect((await send({...recover, confirmAbsent:true})).code).toBe(409);
  f.flags.brokenScan = true;
  expect((await send(recover)).code).toBe(409);
  f.flags.brokenScan = false;
  const { absence } = await send(recover);
  expect(absence).toBeTruthy();
  const confirm = {...recover, confirmAbsent:absence, key:crypto.randomUUID()};
  expect((await f.request(confirm,'other')).code).toBe(409);
  expect((await f.request()).recovery).toBeUndefined();
  expect((await send(body)).code).toBe(409);
  f.flags.brokenScan = true;
  expect((await send(confirm)).code).toBe(409);
  f.flags.brokenScan = false;
  expect(await send(confirm)).toMatchObject({code:200,action:'absent',id:f.id});
  expect(f.logs).toHaveLength(1);
  expect((await send(body)).code).toBe(409);
  expect((await send(confirm)).code).toBe(409);
  expect(f.versions).toHaveLength(0);
  expect((await send({...op(await f.request(),'save'),fields:{}})).code).toBe(200);
});

it('recovers a delayed child on page two and never clears an uncertain audit', async () => {
  const f = songFixture('Waiata');
  f.flags.lostCreate = true;
  await f.request({...op(await f.request(),'create'),versionName:'Late'});
  const late = f.versions.pop();
  const recover = {action:'recover',recovery:(await f.request()).recovery};
  const {absence} = await f.request(recover);
  expect(absence).toBeTruthy();
  f.versions.push(late);
  f.flags.dropLog = true;
  const confirm = {...recover,confirmAbsent:absence};
  expect((await f.request(confirm)).code).toBe(409);
  expect(f.pending).toHaveLength(1);
  expect((await f.request(confirm)).code).toBe(409);
  expect((await f.request()).recovery).toBe(recover.recovery);
  f.logs.push(f.pending[0]);
  expect(await f.request(recover)).toMatchObject({action:'create',id:late.id});
  expect(f.pending).toHaveLength(1);
});

it('reconciles a lost create response and a rejected audit without a second version', async () => {
  const f = songFixture('Waiata');
  const create = { ...op(await f.request(), 'create'), versionName: 'Practice' };
  f.flags.lostCreate = true;
  expect((await f.request(create, 'reader')).code).toBe(502);
  expect((await f.request(create, 'other')).code).toBe(409);
  f.flags.logStatus = 429;
  expect((await f.request(create, 'reader')).code).toBe(429);
  f.flags.logStatus = 0;
  const { recovery } = await f.request(undefined, 'reader');
  expect(await f.request({ action: 'recover', recovery }, 'reader')).toEqual({ code: 200, action: 'create', id: f.versions[0].id });
  expect(f.versions).toHaveLength(1);
  expect(f.logs).toHaveLength(1);
});

it('blocks child edits until the source audit is verified and rejects changed creation retries', async () => {
  const f = songFixture('Waiata');
  const body = { ...op(await f.request(), 'create'), versionName: 'Practice' };
  f.flags.logStatus = 429;
  expect((await f.request(body)).code).toBe(429);
  f.flags.logStatus = 0;
  const child = f.versions[0].id;
  const request = (data?: any) => f.request(data, 'reader', origin, child);
  const edit = { ...op(await request(), 'save'), fields: { Kupu: 'New' } };
  expect((await request(edit)).code).toBe(409);
  expect((await f.request(body)).code).toBe(200);
  expect((await f.request({ ...body, versionName: 'Changed' })).code).toBe(409);
  expect(f.versions).toHaveLength(1);
  const draft = await request(edit);
  expect(draft.initialChild).toBeFalsy();
  const submitted = await request(op(draft, 'submit'));
  expect(await f.request({ ...op(submitted, 'approve'), visibility: 'Unlisted' }, 'a', origin, child))
    .toMatchObject({ visibility: 'Unlisted', current: { Kupu: 'New' } });
});

function songFixture(kind: string) {
  const f = fixture(songs);
  Object.assign(f.props, { 'Record Type': { select: { name: kind } }, 'Website Visibility': { select: { name: 'Unlisted' } },
    'Version Slug': { rich_text: [{ plain_text: 'valid' }] }, 'Website Body Markdown': rich(),
    'Review Status': { select: { name: 'Ready' } }, 'Website Slug': { rich_text: [{ plain_text: 'song' }] }, Artist: rich(), Kupu: rich(), Groups: { relation: [] },
    'Parent Waiata': { relation: kind === 'Version' ? [{ id: crypto.randomUUID() }] : [] } });
  return f;
}

it.each(['Waiata','Version'])('allows audited volunteer drafts and submissions for %s only', async kind => {
  for (const user of ['reader', 'other']) {
    const f = songFixture(kind);
    const field = kind === 'Version' ? 'Kupu' : 'Artist';
    const record = await f.request(undefined, user);
    expect(record.revision).toBeTruthy();
    const body = { ...op(record, 'save'), fields: { [field]: 'Edited' } };
    const saved = await f.request(body, user);
    expect(saved.status).toBe('Draft');
    const reopened = await f.request(undefined, user);
    expect(reopened.fields[field]).toBe('Edited');
    const submitted = await f.request(op(reopened, 'submit'), user);
    expect(submitted.status).toBe('Submitted');
    for (const response of [record, saved, await f.request(body, user), reopened, submitted]) {
      expect(response).not.toHaveProperty('history');
      expect(response).not.toHaveProperty('submittedBy');
    }
    for (const action of ['approve','changes','retry']) expect((await f.request(op(submitted, action, 'reason'), user)).code).toBe(403);
    expect(f.patches.every(patch => !patch[field])).toBe(true);
    const review = await f.request();
    expect(review.submittedBy).toBe(`${user}@example.org`);
    expect((await f.request(op(review, 'approve'))).current[field]).toBe('Edited');
  }
});

it.each(['Waiata','Version'])('approves only allowed %s changes and preserves importer controls', async kind => {
  const f = songFixture(kind);
  const field = kind === 'Version' ? 'Kupu' : 'Artist';
  const record = await f.request();
  expect(record).toMatchObject({ kind, visibility: 'Unlisted' });
  const bad = await f.request({ ...op(record, 'save'), fields: { Public: false } });
  expect(bad.code).toBe(400);
  const saved = await f.request({ ...op(record, 'save'), fields: { [field]: 'Edited' } });
  const review = await f.request(op(saved, 'submit'));
  expect(review.current[field]).toBe('');
  const approved = await f.request(op(review, 'approve'), 'b');
  expect(approved.current[field]).toBe('Edited');
  expect(approved.status).toBe('Approved');
  for (const key of ['Review Status','Public','Website Visibility','Parent Waiata']) expect(f.patches.at(-1)).not.toHaveProperty(key);
  expect(f.props['Submitted By Email'].email).toBe('a@example.org');
});

it('ignores truncated reverse links, but refuses malformed proposals and missing workflow properties', async () => {
  const f = fixture();
  f.props.Waiata = { relation: [], has_more: true };
  expect((await f.request()).code).toBe(200);
  delete f.props.Waiata;
  f.props['Editor Proposal'].rich_text.push({ plain_text: '{"fields":{"Public":true}}' });
  expect((await f.request()).code).toBe(409);
  f.props['Editor Proposal'] = rich();
  delete f.props['Submitted Hash'];
  expect((await f.request()).code).toBe(409);
});
