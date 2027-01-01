import { songs, groups, editorState, groupChoices } from './catalog';
import { catalogFields, catalogHash, catalogPatch, legacyFields, assertSafe, type SongOptions } from './catalog-fields';
import { NotionClient, NotionError, submissionMetadata, reviewStatus, websiteVisibility } from './notion';
import type { Actor, Env } from './types';
import { hashFields } from './workflows';

export class CatalogError extends Error {
  constructor(message: string, readonly status = 409) { super(message); }
}

class AuditRejected extends CatalogError {}

function text(prop: any): string {
  return (prop.rich_text ?? prop.title).map((part: any) => part.plain_text ?? part.text.content).join('');
}

async function songOptions(client: NotionClient): Promise<SongOptions> {
  const schema = await client.request(`data_sources/${songs}`);
  function names(key: keyof SongOptions): string[] {
    const prop = schema.properties?.[key];
    const options = prop?.multi_select?.options;
    if (prop?.type !== 'multi_select' || !Array.isArray(options) ||
        options.some(item => typeof item?.name !== 'string' || !item.name.trim())) {
      throw new CatalogError('Invalid Waiata options schema');
    }
    const labels = options.map(item => item.name);
    try { labels.forEach(assertSafe); }
    catch { throw new CatalogError('Unsafe Waiata option'); }
    return labels;
  }
  return { Category: names('Category'), Tags: names('Tags') };
}

async function snapshot(page: any, id: string, getOptions?: () => Promise<SongOptions>) {
  const source = page.parent?.data_source_id;
  if (page.id !== id || page.archived || page.in_trash || ![songs, groups].includes(source)) {
    throw new CatalogError('Catalog record not found', 404);
  }
  const p = page.properties;
  const kind: string = source === groups ? 'Group' : p['Record Type']?.select?.name;
  if (source === songs && !['Waiata', 'Version'].includes(kind)) throw new CatalogError('Unknown record type');
  const name = text(p.Name).trim();
  if (!name || (source === songs && (p.Groups?.has_more || p['Parent Waiata']?.has_more)) ||
      ['Editor State', 'Editor Proposal', 'Submitted Hash'].some(key => !Array.isArray(p[key]?.rich_text)) ||
      !Object.hasOwn(p['Submitted By Email'] ?? {}, 'email') || !Object.hasOwn(p['Submitted At'] ?? {}, 'date')) {
    throw new CatalogError('Incomplete catalog record or editor schema');
  }
  const status = editorState(p);
  const visibility = kind === 'Group' ? (p.Public.checkbox ? 'Public' : 'Draft') : websiteVisibility(page);
  const current = catalogFields(page, kind);
  const canonical = await catalogHash(page, kind);
  const raw = text(p['Editor Proposal']);
  let proposal;
  try { proposal = raw ? JSON.parse(raw) : null; }
  catch { throw new CatalogError('Invalid Editor Proposal'); }
  const pending = ['Draft', 'Submitted', 'Changes Requested'].includes(status);
  // Expand only exact pre-extension proposals. Keep raw unchanged for audited revisions.
  const fields = proposal?.fields;
  const matches = (keys: string[]) => Object.keys(fields).length === keys.length && keys.every(key =>
    Array.isArray(current[key]) ? Array.isArray(fields[key]) && fields[key].every((item: unknown) => typeof item === 'string')
      : typeof fields[key] === 'string');
  if (pending !== Boolean(raw) || (pending && (!proposal?.base || !proposal.token || !fields ||
      !(matches(Object.keys(current)) || matches(legacyFields(kind)))))) {
    throw new CatalogError('Invalid proposal state');
  }
  const submission = submissionMetadata(page);
  const trusted = submission.hash || (p['Editor Baseline'] && text(p['Editor Baseline']));
  if (trusted !== canonical || (status === 'Approved' && !submission.hash)) {
    throw new CatalogError('The original record changed outside the editor. Check it before editing.');
  }
  if (submission.at) submission.at = new Date(submission.at).toISOString();
  const revision = await hashFields([id, kind, canonical, reviewStatus(page), status, raw, submission]);
  return { page, canonical, proposal, submission, view: { id, kind, name, revision, status, visibility,
    ...(kind === 'Version' && status === 'Draft' && proposal?.source !== undefined ? { initialChild: true } : {}),
    ...(kind === 'Waiata' && getOptions ? { options: await getOptions() } : {}),
    current, fields: { ...current, ...fields }, submittedBy: status === 'Approved' ? submission.email : proposal?.submittedBy ?? '' } };
}

async function history(client: NotionClient, id: string) {
  const rows: any[] = [];
  const seen = new Set<string>();
  let cursor: string | undefined;
  for (;;) {
    const result = await client.queryLogs({ filter: { property: 'Catalog ID', rich_text: { equals: id } },
      sorts: [{ property: 'Timestamp', direction: 'descending' }], page_size: 100, start_cursor: cursor });
    rows.push(...result.results);
    if (result.has_more === false) break;
    cursor = result.next_cursor;
    if (result.has_more !== true || typeof cursor !== 'string' || !cursor.trim() || seen.has(cursor)) {
      throw new CatalogError('Invalid history cursor');
    }
    seen.add(cursor);
  }
  return rows.map(row => {
    const p = row.properties;
    if (row.parent?.data_source_id !== client.requireEditLog() || text(p['Catalog ID']) !== id) throw new CatalogError('Invalid history');
    return { requestId: p['Request ID'] && text(p['Request ID']), key: text(p['Idempotency Key']), after: text(p['After Hash']), before: text(p['Before Hash']),
      summary: p['Change Summary'] && text(p['Change Summary']),
      role: p['Actor Role'].select.name, actor: p['Actor Email'].email, action: text(p.Action), at: p.Timestamp.date.start, comment: text(p.Comment) };
  });
}

const uuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
const adding = (action: string) => action === 'create' || action === 'duplicate';

function eligible(page: any, field: string) {
  const slug = page.properties[field];
  return ['Ready', 'Needs content review', 'Needs group review'].includes(reviewStatus(page)) &&
    Array.isArray(slug?.rich_text) && !slug.has_more &&
    /^[\p{L}\p{N}](?:[\p{L}\p{N}-]*[\p{L}\p{N}])?$/u.test(text(slug).trim());
}

function checkVersionBody(props: any) {
  // assembled_body strips Python whitespace before choosing the legacy fallback.
  // Check the actual post-patch properties, not the pre-edit text or marked preview.
  const populated = (name: string) => props[name] && /[^\p{White_Space}\x1c-\x1f]/u.test(text(props[name]));
  if (['Kaupapa','Kupu','Translation','Meaning','Notes'].some(populated)) return;
  const legacy = props['Website Body Markdown'];
  if (!Array.isArray(legacy?.rich_text) || legacy.has_more || legacy.rich_text.length) {
    throw new CatalogError('Cannot verify an empty legacy body. Add reviewed content before approval.');
  }
}

function parentId(page: any): string {
  const parent = page.properties['Parent Waiata'];
  if (parent?.has_more || parent?.relation?.length !== 1 || !uuid.test(parent.relation[0].id)) {
    throw new CatalogError('Expected a single parent Waiata');
  }
  return parent.relation[0].id;
}

// Scan the whole source: a changed relation or slug must not hide a late insert.
async function locateCreation(client: NotionClient, source: string, requestId: string) {
  const pages = new Set<string>(), cursors = new Set<string>();
  let cursor: string | undefined, match: string | undefined;
  const invalid = () => new CatalogError('Cannot verify Version creation');
  for (;;) {
    const result = await client.request(`data_sources/${songs}/query`, { method: 'POST',
      body: JSON.stringify({ start_cursor: cursor, page_size: 100 }) });
    if (!Array.isArray(result.results)) throw invalid();
    for (const row of result.results) {
      if (row?.parent?.data_source_id !== songs || !uuid.test(row.id) || pages.has(row.id)) throw invalid();
      pages.add(row.id);
      const markers = ['Version Slug','Editor Proposal'].map(name => {
        const prop = row.properties?.[name];
        if (!Array.isArray(prop?.rich_text) || prop.has_more || prop.rich_text.some((part:any) =>
          typeof (part?.plain_text ?? part?.text?.content) !== 'string')) throw invalid();
        return text(prop);
      });
      if (markers.some(value => value.includes(requestId))) {
        if (match || row.archived || row.in_trash) throw invalid();
        match = row.id;
      }
    }
    if (result.has_more === false && result.next_cursor == null) break;
    cursor = result.next_cursor;
    if (result.has_more !== true || typeof cursor !== 'string' || !cursor.trim() || cursors.has(cursor) || cursors.size >= 50) throw invalid();
    cursors.add(cursor);
  }
  if (!pages.has(source)) throw invalid();
  return match;
}

async function siblings(client: NotionClient, parent: string) {
  const rows: any[] = [];
  const seen = new Set<string>();
  let cursor: string | undefined;
  for (;;) {
    const result = await client.request(`data_sources/${songs}/query`, { method: 'POST', body: JSON.stringify({
      filter: { property: 'Parent Waiata', relation: { contains: parent } }, start_cursor: cursor, page_size: 100 }) });
    for (const row of result.results) {
      if (row.parent?.data_source_id !== songs || !uuid.test(row.id) || parentId(row) !== parent ||
          row.properties['Record Type']?.select?.name !== 'Version') throw new CatalogError('Invalid sibling');
      if (!row.archived && !row.in_trash) rows.push(row);
    }
    if (result.has_more === false) return rows;
    cursor = result.next_cursor;
    if (result.has_more !== true || !cursor || seen.has(cursor) || seen.size >= 50) throw new CatalogError('Invalid sibling cursor');
    seen.add(cursor);
  }
}

async function archivePatch(client: NotionClient, before: Snapshot, actor: Actor, comment: string) {
  const { view, page } = before;
  if (!comment.trim()) throw new CatalogError('Archive reason required', 400);
  if (view.kind !== 'Version' || before.proposal || page.properties['Default Version']?.checkbox !== false ||
      !['Public', 'Unlisted'].includes(view.visibility) || !['Ready', 'Needs content review', 'Needs group review'].includes(reviewStatus(page))) {
    throw new CatalogError('Cannot archive a default, unpublished or pending Version');
  }
  const parent = parentId(page);
  if (view.visibility === 'Public') {
    // Multiple Public Versions require a default in the importer. Unlike a count,
    // this witness cannot itself be removed by a simultaneous archive.
    const defaults = (await siblings(client, parent)).filter(row => row.id !== view.id &&
      websiteVisibility(row) === 'Public' && row.properties['Default Version']?.checkbox === true);
    if (defaults.length !== 1) throw new CatalogError('Keep a public default Version');
    await snapshot(defaults[0], defaults[0].id);
  }
  const visibility = { 'Website Visibility': { select: { name: 'Draft' } } };
  const hash = await catalogHash({ properties: { ...page.properties, ...visibility } }, 'Version');
  return { ...visibility, 'Editor State': rich('Approved'), 'Submitted Hash': rich(hash),
    'Submitted By Email': { email: actor.email }, 'Submitted At': { date: { start: new Date(Math.floor(Date.now() / 60000) * 60000).toISOString() } } };
}

async function versionProperties(before: Snapshot, body: any, token: string, choices: Choices) {
  const duplicate = body.action === 'duplicate';
  if (before.view.kind !== (duplicate ? 'Version' : 'Waiata')) throw new CatalogError('Wrong source for Version');
  const parent = duplicate ? parentId(before.page) : before.view.id;
  const name = body.versionName.trim();
  const stem = name.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  try { assertSafe(name); assertSafe(before.view.name); }
  catch { throw new CatalogError('Invalid version text', 400); }
  if (!stem || name.length > 120 || /[\/\\\r\n\t]/.test(name)) throw new CatalogError('Invalid version name', 400);
  // Omitted URL/number/array/checkbox values hash differently after insertion.
  const properties = {
    Name: { title: rich(before.view.name).rich_text }, 'Record Type': { select: { name: 'Version' } },
    'Review Status': { select: { name: 'Needs content review' } }, 'Website Visibility': { select: { name: 'Draft' } },
    'Version Name': rich(name), 'Version Slug': rich(`${stem}-${token}`), 'Parent Waiata': { relation: [{ id: parent }] },
    'Default Version': { checkbox: false }, Public: { checkbox: false }, Featured: { checkbox: false },
    'Display Order': { number: null }, Tags: { multi_select: [] }, Category: { multi_select: [] }, Groups: { relation: [] },
    'Audio URL': { url: null }, 'Video URL': { url: null }, 'Image URL': { url: null }, 'PDF URL': { url: null },
  };
  if (duplicate) {
    try {
      const copy = { ...before.view.current, 'Version Name': name };
      Object.assign(properties, catalogPatch({ properties }, 'Version', copy, choices));
    } catch { throw new CatalogError('Cannot copy unsupported Version fields', 400); }
  }
  const base = await catalogHash({ properties }, 'Version');
  const fields = catalogFields({ properties }, 'Version');
  return { ...properties, 'Editor Baseline': rich(base), ...pending('Draft', { base, token, fields, source: before.view.id }) };
}

export async function catalogRecord(id: string, client: NotionClient, actor: Actor, env: Env, fetcher: typeof fetch, body?: any) {
  type Pending = { expected: string; status: string; requestId: string; auditStarted: boolean;
    child?: { id?: string; digest: string; absence?: string; closing?: boolean };
    audit?: { actorHash: string; key: string; revision: string; action: string; comment: string } };
  const claims = env.VISIBILITY_CLAIMS;
  const stub = claims?.get(claims.idFromName(`catalog:${id}`));
  const actorHash = await hashFields([id, actor.email]);
  async function inspect(): Promise<Pending | undefined> {
    if (!stub) return;
    const response = await stub.fetch('https://catalog.internal/', { headers: { 'X-Catalog-Inspect': '1' } });
    const raw = await response.text();
    const parked: Pending | undefined = raw ? JSON.parse(raw) : undefined;
    if (parked?.audit?.actorHash === actorHash &&
        (actor.role === 'admin' || adding(parked.audit.action) || ['save', 'submit'].includes(parked.audit.action))) return parked;
  }
  let options: Promise<SongOptions> | undefined;
  const load = async () => snapshot(await client.request(`pages/${id}`), id, () => options ??= songOptions(client));
  if (body === undefined) {
    const { view } = await load();
    const choices = view.kind === 'Version' ? await groupChoices(client) : [];
    if (actor.role !== 'admin' && view.kind === 'Group') {
      const { kind, name, status, visibility, current } = view;
      const { 'Image URL': image, ...fields } = current;
      return { id, kind, name, status, visibility, fields, groups: choices };
    }
    const parked = await inspect();
    const recovery = parked?.expected === view.revision ? parked.requestId : undefined;
    if (actor.role !== 'admin') return { ...editorDetail(view, choices), recovery };
    return { ...detail(view, choices, await history(client, id)), recovery };
  }
  if (actor.role !== 'admin' && !adding(body.action) && !['save', 'submit', 'recover'].includes(body.action)) {
    throw new CatalogError('access denied', 403);
  }
  const recovering = body.action === 'recover';
  const recovery = recovering ? body.recovery : undefined;
  const confirmation = recovering ? body.confirmAbsent : undefined;
  if (adding(body.action) && body.comment === undefined) body = { ...body, comment: '' };
  if (!recovering) validate(body);
  if (!stub) throw new CatalogError('Catalog locking unavailable', 503);
  const token = crypto.randomUUID();
  let key: string;
  if (recovering) {
    const parked = await inspect();
    // The browser may attach its usual transport key. Only the server's saved key authorises recovery.
    if (!parked?.audit || parked.requestId !== body.recovery ||
        (confirmation !== undefined && (!parked.child?.absence || confirmation !== parked.child.absence || parked.child.id)) ||
        Object.keys(body).some(field => !['action', 'recovery', 'key', 'confirmAbsent'].includes(field))) {
      throw new CatalogError('No matching pending edit');
    }
    key = parked.audit.key;
    body = parked.audit;
  } else if (adding(body.action)) {
    const identity = await hashFields([actor.email, id, body.key]);
    key = `${identity}:${await hashFields([body.action, body.versionName, body.comment, body.revision])}`;
  } else key = await hashFields([actor.email, id, body]);
  const claim = (method: string, checkpoint?: string) => stub.fetch('https://catalog.internal/', {
    method, body: token, headers: { 'X-Catalog-Key': key, 'X-Catalog-Checkpoint': encodeURIComponent(checkpoint ?? ''),
      ...(recovering ? { 'X-Catalog-Recover': '1' } : {}) },
  });
  const grant = await claim('POST');
  if (!grant.ok) throw new CatalogError('Edit in progress or awaiting verification');
  if (recovering && grant.status === 204) throw new CatalogError('Pending edit unavailable');
  let pending = grant.status === 204 ? undefined : await grant.json<Pending>();
  try {
    if (recovering && (pending?.requestId !== recovery || pending?.audit?.actorHash !== actorHash ||
        (confirmation !== undefined && (pending.child?.absence !== confirmation || pending.child?.id)))) {
      throw new CatalogError('No matching pending edit');
    }
    const before = await load();
    const { view } = before;
    if (actor.role !== 'admin' && view.kind === 'Group') throw new CatalogError('access denied', 403);
    const choices = view.kind === 'Version' ? await groupChoices(client) : [];
    const logs = await history(client, id);
    const source = before.proposal?.source;
    if (source !== undefined && (!uuid.test(source) || !(await history(client, source)).some(log =>
      log.requestId === before.proposal.token && log.after === view.revision && log.summary === `Version: ${id}` &&
      ['catalog create', 'catalog duplicate'].includes(log.action)))) {
      throw new CatalogError('Finish the creation audit on the source before editing this Version');
    }
    if (pending && !pending.audit) {
      // Older checkpoints can be upgraded only on exact replay.
      pending.audit = { actorHash, key, revision: body.revision, action: body.action, comment: body.comment.trim() };
    }
    if (!pending) {
      const replay = logs.find(log => log.key === key && log.actor === actor.email);
      if (adding(body.action) && !replay && logs.some(log => log.key.startsWith(key.split(':')[0] + ':'))) {
        throw new CatalogError('Creation key already used with another request');
      }
      if (adding(body.action) && replay) {
        const child = replay.summary?.slice('Version: '.length);
        if (!child || !uuid.test(child) || replay.action !== `catalog ${body.action}`) throw new CatalogError('Invalid creation audit');
        return { id: child, action: body.action };
      }
      // The audit proves the archive, not the later dispatch. Never redispatch on replay.
      if (replay?.after === view.revision && body.action === 'archive') {
        return { id, action: 'archive', publication: { dispatched: null } };
      }
      if (replay?.after === view.revision) return actor.role === 'admin' ? detail(view, choices, logs) : editorDetail(view, choices);
      if (replay || body.revision !== view.revision) throw new CatalogError('Stale revision. Reopen the record.');
      const properties = adding(body.action) ? await versionProperties(before, body, token, choices) : undefined;
      const patch = properties ? {} : body.action === 'archive' ? await archivePatch(client, before, actor, body.comment)
        : await transition(before, body, choices, token, actor, logs);
      const expected = properties ? before : await snapshot({ ...before.page, properties: { ...before.page.properties, ...patch } }, id);
      if ((await load()).view.revision !== view.revision) throw new CatalogError('Record changed during edit');
      if (body.action === 'approve' && view.kind === 'Version') checkVersionBody(expected.page.properties);
      if (body.action === 'approve' && view.kind === 'Version' && view.visibility === 'Draft') {
        if (!eligible(expected.page, 'Version Slug')) throw new CatalogError('Check Version Slug and Review Status before release');
        const parent = parentId(before.page);
        const main = await snapshot(await client.request(`pages/${parent}`), parent);
        if (main.view.kind !== 'Waiata' || !['Public', 'Unlisted'].includes(main.view.visibility) ||
            !eligible(main.page, 'Website Slug')) {
          throw new CatalogError('The parent Waiata must be publishable before approving this Version');
        }
      }
      pending = { expected: expected.view.revision, status: view.status, requestId: token, auditStarted: false,
        audit: { actorHash, key, revision: body.revision, action: body.action, comment: body.comment.trim() } };
      if (body.action !== 'retry') {
        try {
          if (properties) {
            pending.child = { digest: await hashFields([text(properties['Editor Baseline']), text(properties['Editor Proposal'])]) };
            const row = await client.request('pages', { method: 'POST', body: JSON.stringify({
              parent: { type: 'data_source_id', data_source_id: songs }, properties }) });
            if (!uuid.test(row.id)) throw new CatalogError('Missing created Version ID');
            pending.child.id = row.id;
          } else await client.patch(id, patch);
        }
        catch (error) {
          if (error instanceof NotionError && [400, 401, 403, 404, 409, 413, 422, 429].includes(error.upstreamStatus ?? 0)) {
            pending = undefined;
          }
          throw error;
        }
      }
    }
    let after = await load();
    if (after.view.revision !== pending.expected) throw new CatalogError('Catalog readback mismatch');
    if (pending.child) {
      if (!pending.child.id) {
        // A lost POST response is verification-only. Never create twice.
        const found = await locateCreation(client, id, pending.requestId);
        if (found && pending.child.closing) throw new CatalogError('Late Version found during history verification');
        if (found) pending.child.id = found;
        else if (recovering && !pending.child.closing && !pending.auditStarted) {
          if (logs.some(log => log.requestId === pending!.requestId || log.key === key)) throw new CatalogError('Check creation history');
          if (!confirmation) {
            pending.child.absence = token;
            return { id, action: 'check', absence: token };
          }
          pending.child.closing = true;
        }
        if (pending.child.closing) {
          // Record a distinct terminal event so delayed retries cannot reuse the creation key.
          const verifyOnly = pending.auditStarted;
          pending.auditStarted = true;
          try {
            await audit(client, actor, { action:'absent', comment:`No Version found after ${body.action}.` },
              view, view, key, pending.requestId, verifyOnly);
          } catch (error) {
            if (error instanceof AuditRejected) {
              pending.auditStarted = false;
              pending.child.closing = false;
            }
            throw error;
          }
          pending = undefined;
          return { id, action:'absent' };
        }
      }
      const child = pending.child.id;
      if (!child) throw new CatalogError('Creation not confirmed');
      after = await snapshot(await client.request(`pages/${child}`), child);
      if (after.view.kind !== 'Version' || after.view.status !== 'Draft' || after.submission.hash ||
          reviewStatus(after.page) !== 'Needs content review' ||
          await hashFields([after.canonical, text(after.page.properties['Editor Proposal'])]) !== pending.child.digest) {
        throw new CatalogError('Created Version mismatch');
      }
    }
    const original = { ...view, revision: body.revision, status: pending.status };
    const verifyOnly = pending.auditStarted;
    pending.auditStarted = true;
    const updated = await audit(client, actor, body, original, after.view, key, pending.requestId, verifyOnly)
      .catch(error => {
        if (pending && error instanceof AuditRejected) pending.auditStarted = false;
        throw error;
      });
    pending = undefined;
    if (adding(body.action)) return { id: after.view.id, action: body.action };
    if (body.action === 'archive') {
      return { id, action: 'archive', publication: await dispatch(env, fetcher, token) };
    }
    if (actor.role !== 'admin') return editorDetail(after.view, choices);
    const result = detail(after.view, choices, updated);
    if (recovering && ['approve','retry'].includes(body.action)) {
      return { ...result, action: body.action, message: 'Approval history recovered. Publication still needs to be requested. Use Retry publish.' };
    }
    if (recovering || (body.action !== 'approve' && body.action !== 'retry')) return result;
    const publication = await dispatch(env, fetcher, token);
    return { ...result, publication, message: publication.dispatched ? 'Publication requested.' : 'Approved, but dispatch not confirmed. Retry publish.' };
  } finally {
    // Never release ownership while an upstream write could still land.
    if (pending) await claim('PUT', JSON.stringify(pending));
    else await claim('DELETE');
  }
}

type Snapshot = Awaited<ReturnType<typeof snapshot>>;
type Choices = Awaited<ReturnType<typeof groupChoices>>;
type History = Awaited<ReturnType<typeof history>>;
function editorDetail(view: Snapshot['view'], groups: Choices) {
  const { id, kind, name, revision, status, visibility, current, fields } = view;
  return { id, kind, name, revision, status, visibility, current, fields, groups,
    ...(view.initialChild ? { initialChild: true } : {}), ...(view.options ? { options: view.options } : {}) };
}

function detail(view: Snapshot['view'], groups: Choices, logs: History) {
  return { ...view, groups, history: logs.map(({ actor, action, at, comment }) => ({ actor, action, at, comment })) };
}

function validate(body: any) {
  const keys = ['action', 'revision', 'comment', 'key'];
  if (adding(body.action)) {
    keys.push('versionName');
    if (typeof body.versionName !== 'string') throw new CatalogError('Version name required', 400);
  }
  if (body.action === 'save') keys.push('fields');
  if (body.action === 'approve') keys.push('visibility');
  if (Object.keys(body).some(key => !keys.includes(key)) || typeof body.key !== 'string' ||
      !uuid.test(body.key) ||
      typeof body.comment !== 'string' || body.comment.length > 1900 || typeof body.revision !== 'string' ||
      (!adding(body.action) && !['save', 'submit', 'changes', 'approve', 'retry', 'archive'].includes(body.action))) throw new CatalogError('Invalid catalog request', 400);
}

function rich(value: string) {
  const chunks = value.match(/[\s\S]{1,950}/gu) ?? [];
  return { rich_text: chunks.map(content => ({ type: 'text', text: { content } })) };
}

function pending(status: string, proposal: object) {
  const raw = JSON.stringify(proposal);
  if (raw.length > 64000) throw new CatalogError('Proposal too large', 413);
  return { 'Editor Proposal': rich(raw), 'Editor State': rich(status) };
}

async function transition(before: Snapshot, body: any, choices: Choices, token: string, actor: Actor, logs: History) {
  const { page, canonical, view, proposal, submission } = before;
  const { action } = body;
  const release = view.kind === 'Version' && view.visibility === 'Draft';
  if (action === 'approve' && (release ? body.visibility !== 'Unlisted' : body.visibility !== undefined)) {
    throw new CatalogError('Only Draft Versions require explicit Unlisted approval', 400);
  }
  const audited = (event: string, email?: string) => logs.some(log => log.after === view.revision &&
    log.action === `catalog ${event}` && (!email || log.actor === email) &&
    (log.role === 'admin' || (view.kind !== 'Group' && ['save', 'submit'].includes(event) &&
      ['editor', 'approver'].includes(log.role))));
  if (action === 'retry') {
    if (view.status !== 'Approved' || submission.hash !== canonical || !audited(release ? 'archive' : 'approve')) {
      throw new CatalogError('No verified approved revision to publish');
    }
    return {};
  }
  if (proposal && proposal.base !== canonical) throw new CatalogError('Canonical fields changed since draft');
  if (action === 'save' && (!body.fields || typeof body.fields !== 'object' || Array.isArray(body.fields))) {
    throw new CatalogError('Invalid fields', 400);
  }
  const fields = { ...view.fields, ...body.fields };
  let changes;
  // Returning a proposal for correction must work even if a selected option was removed.
  try { changes = action === 'changes' ? {} : catalogPatch(page, view.kind, fields, choices, view.options); }
  catch { throw new CatalogError('Invalid or unsupported catalog fields', 400); }
  const draft = { base: canonical, fields, token };
  if (action === 'save' && view.status !== 'Submitted') return pending('Draft', draft);
  if (action === 'submit' && view.status === 'Draft' && proposal && audited('save')) {
    if (!release && !Object.keys(changes).length) throw new CatalogError('Nothing has changed', 400);
    const submittedAt = new Date(Math.floor(Date.now() / 60000) * 60000).toISOString();
    return pending('Submitted', { ...draft, submittedBy: actor.email, submittedAt });
  }
  if (view.status !== 'Submitted' || !proposal?.submittedBy || !audited('submit', proposal.submittedBy)) {
    throw new CatalogError('No verified submission for this revision');
  }
  if (action === 'changes') {
    if (!body.comment.trim()) throw new CatalogError('Review comment required', 400);
    return pending('Changes Requested', draft);
  }
  if (action !== 'approve') throw new CatalogError('Invalid transition');
  if (proposal.submittedBy === actor.email && !body.comment.trim()) throw new CatalogError('Self-approval reason required', 400);
  if (release) changes['Website Visibility'] = { select: { name: 'Unlisted' } };
  const approved = { ...page, properties: { ...page.properties, ...changes } };
  return { ...changes, 'Editor Proposal': rich(''), 'Editor State': rich('Approved'),
    'Submitted Hash': rich(await catalogHash(approved, view.kind)),
    'Submitted By Email': { email: proposal.submittedBy }, 'Submitted At': { date: { start: proposal.submittedAt } } };
}

async function dispatch(env: Env, fetcher: typeof fetch, traceId: string) {
  const { GITHUB_OWNER: owner, GITHUB_REPO: repo, GITHUB_TOKEN: token } = env;
  const url = `https://api.github.com/repos/${owner}/${repo}/actions/workflows/import-notion-waiata.yml/dispatches`;
  if (!token || !owner || !repo) return { traceId, dispatched: false };
  try {
    const response = await fetcher(url, { method: 'POST', redirect: 'error', headers: {
      Authorization: `Bearer ${token}`, Accept: 'application/vnd.github+json', 'User-Agent': 'owairoa-catalog-editor',
      'Content-Type': 'application/json',
    }, body: JSON.stringify({ ref: 'main', inputs: { publication_trace_id: traceId } }) });
    return { traceId, dispatched: response.ok };
  } catch { return { traceId, dispatched: false }; }
}

async function audit(client: NotionClient, actor: Actor, body: any, before: Snapshot['view'], after: Snapshot['view'], key: string, token: string, verifyOnly: boolean) {
  const action = `catalog ${body.action}`;
  const summary = adding(body.action) ? `Version: ${after.id}` : `${before.kind}: ${before.status} → ${after.status}`;
  const comment = body.comment.trim();
  if (!verifyOnly) await client.log({
    Action: { title: rich(action).rich_text }, 'Catalog ID': rich(before.id),
    'Actor Email': { email: actor.email }, 'Actor Role': { select: { name: actor.role } },
    Timestamp: { date: { start: new Date().toISOString() } }, 'Before Hash': rich(before.revision),
    'After Hash': rich(after.revision), 'Change Summary': rich(summary),
    Comment: rich(comment), 'Idempotency Key': rich(key), 'Request ID': rich(token),
  }).catch(error => {
    // Only a definitive rejection of the insert itself permits another POST.
    if (error instanceof NotionError && (error.upstreamStatus === 400 || error.upstreamStatus === 429)) {
      throw new AuditRejected('Edit applied. Reopen the record to retry the history entry.', error.upstreamStatus);
    }
    throw error;
  });
  const logs = await history(client, before.id);
  if (!logs.some(log => log.requestId === token && log.key === key && log.actor === actor.email && log.role === actor.role && log.action === action &&
    log.before === before.revision && log.after === after.revision && log.comment === comment &&
    (!adding(body.action) || log.summary === summary))) throw new CatalogError('Audit readback mismatch');
  return logs;
}
