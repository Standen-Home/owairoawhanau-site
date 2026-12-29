import {
  assertResourceSchema, isActuallySubmitted, managedFields, managedPayload, NotionClient, NotionError,
  publicationRevision, reviewStatus, submissionMetadata, websiteVisibility,
} from './notion';
import type { Actor, Env, ResourceFields } from './types';

interface BaseInput { id: string; actor: Actor; env: Env; fetcher?: typeof fetch; idempotencyKey?: string; requestId?: string }
const rich = (value: string) => ({ rich_text: value ? [{ type: 'text', text: { content: value } }] : [] });
const title = (value: string) => ({ title: [{ type: 'text', text: { content: value } }] });
const clearSubmission = { 'Submitted Hash': { rich_text: [] }, 'Submitted By Email': { email: null }, 'Submitted At': { date: null } };

export async function hashFields(fields: unknown): Promise<string> {
  const bytes = new TextEncoder().encode(JSON.stringify(fields));
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
  return [...digest].map(value => value.toString(16).padStart(2, '0')).join('');
}
const hashPage = (page: any) => hashFields(publicationRevision(page));

const equalFields = (left: ResourceFields, right: ResourceFields) =>
  (Object.keys(left) as (keyof ResourceFields)[]).every(key => JSON.stringify(left[key]) === JSON.stringify(right[key]));
function logProperties(input: { id: string; actor: Actor; action: string; beforeHash: string; afterHash: string; summary: string; comment?: string; idempotencyKey?: string; requestId?: string }) {
  return {
    Action: title(input.action), Resource: { relation: [{ id: input.id }] }, 'Actor Email': { email: input.actor.email },
    'Actor Role': { select: { name: input.actor.role } }, Timestamp: { date: { start: new Date().toISOString() } },
    'Before Hash': rich(input.beforeHash), 'After Hash': rich(input.afterHash), 'Change Summary': rich(input.summary),
    Comment: rich(input.comment ?? ''), 'Idempotency Key': rich(input.idempotencyKey ?? ''), 'Request ID': rich(input.requestId ?? ''),
  };
}

export class ResourceValidationError extends Error {}
function numericEntity(digits: string, radix: number): string {
  const point = Number.parseInt(digits, radix);
  if (point > 0x10ffff) throw new ResourceValidationError('Invalid Website Body Markdown entity');
  return String.fromCodePoint(point);
}
function validateFields(fields: ResourceFields): void {
  if (!fields || typeof fields !== 'object') throw new ResourceValidationError('invalid resource fields');
  const keys = Object.keys(fields).sort();
  const expected = ['englishTitle', 'keywords', 'name', 'summary', 'tags', 'websiteBodyMarkdown', 'websiteDescription'];
  if (JSON.stringify(keys) !== JSON.stringify(expected)) throw new ResourceValidationError('only managed resource fields may be written');
  if (!Array.isArray(fields.tags) || Object.entries(fields).some(([key, value]) => key !== 'tags' && typeof value !== 'string')) throw new ResourceValidationError('invalid resource fields');
  if (!fields.name.trim()) throw new ResourceValidationError('name is required');
  if (fields.tags.some(tag => typeof tag !== 'string' || !tag.trim() || tag.includes(','))) throw new ResourceValidationError('invalid resource tags');
  const limits: Record<Exclude<keyof ResourceFields, 'tags'>, number> = { name: 300, englishTitle: 300, summary: 2_000, websiteDescription: 2_000, keywords: 2_000, websiteBodyMarkdown: 50_000 };
  for (const [key, limit] of Object.entries(limits)) if (fields[key as keyof typeof limits].length > limit) throw new ResourceValidationError(`${key} is too long`);
  if (fields.tags.length > 50 || fields.tags.some(tag => tag.length > 100)) throw new ResourceValidationError('tags are too long');
  const body = fields.websiteBodyMarkdown;
  if (/<\s*\/?\s*[A-Za-z][A-Za-z0-9-]*(?:\s|\/?>)/.test(body)) throw new ResourceValidationError('Website Body Markdown contains raw HTML');
  let normalized = body
    .replace(/&#x([0-9a-f]+);?/gi, (_, hex) => numericEntity(hex, 16))
    .replace(/&#([0-9]+);?/g, (_, decimal) => numericEntity(decimal, 10))
    .replace(/&colon;/gi, ':')
    .replace(/&(?:NewLine|Tab);/gi, '');
  for (let index = 0; index < 3; index += 1) {
    normalized = normalized.replace(/(?:%[\da-f]{2})+/gi, encoded => {
      try { return decodeURIComponent(encoded); }
      catch {
        // Literal percentages can resemble invalid UTF-8. Still decode adjacent ASCII scheme bytes.
        return encoded.replace(/%([0-7][\da-f])/gi, (_, hex) => String.fromCharCode(parseInt(hex, 16)));
      }
    });
  }
  normalized = normalized.replace(/[\s\u0000-\u001f\u007f]+/g, '');
  if (/(?:javascript|data|vbscript):/i.test(normalized)) throw new ResourceValidationError('Website Body Markdown contains an unsafe link scheme');
}

async function checkedClient(input: BaseInput) {
  const notion = new NotionClient(input.env, input.fetcher);
  notion.requireEditLog();
  const type = assertResourceSchema(await notion.schema());
  return Object.assign(notion, { review: (name: string) => ({ [type]: { name } }) });
}
function assertSubmitted(page: any, hash: string) {
  if (!isActuallySubmitted(page, hash)) throw new Error('resource does not have an exact submitted revision');
  return submissionMetadata(page);
}

function requireVisibility(page: any) {
  if (!['Public', 'Unlisted'].includes(websiteVisibility(page))) {
    throw new ResourceValidationError('An admin must set Website Visibility to Public or Unlisted in Edit, save changes and resubmit for review.');
  }
}

type SaveInput = BaseInput & { fields: ResourceFields; websiteVisibility?: unknown };

export async function saveResource(input: SaveInput) {
  validateFields(input.fields);
  const notion = await checkedClient(input);
  const choice = input.websiteVisibility;
  if (choice === undefined) return commitSave(input, notion, () => {});
  if (input.actor.role !== 'admin' || (choice !== 'Public' && choice !== 'Unlisted')) throw new ResourceValidationError('Invalid Website Visibility choice');
  const page = await notion.page(input.id);
  if (page.properties?.['Website Visibility']?.select !== null) throw new ResourceValidationError('Website Visibility is already set or unavailable. Reopen the resource.');
  const claims = input.env.VISIBILITY_CLAIMS;
  if (!claims || !page.id) throw new NotionError('Visibility protection is not configured', 503);
  const stub = claims.get(claims.idFromName(page.id.replaceAll('-', '').toLowerCase()));
  const token = crypto.randomUUID();
  const claim = (method: string) => stub.fetch('https://visibility.internal/', { method, body: token });
  const result = await claim('POST');
  if (result.status === 409) throw new Error('Visibility state is being set or needs verification. Reopen the resource.');
  if (result.status !== 204) throw new NotionError('Visibility protection unavailable', 503);
  let attempted = false;
  try {
    return await commitSave(input, notion, value => { attempted = value; });
  } catch (e) {
    // Never unlock an ambiguous PATCH, a completed update or a failed audit.
    if (!attempted) await claim('DELETE');
    throw e;
  }
}

async function commitSave(input: SaveInput, notion: Awaited<ReturnType<typeof checkedClient>>, markAttempt: (value: boolean) => void) {
  const beforePage = await notion.page(input.id);
  if (reviewStatus(beforePage) === 'Approval in Progress') throw new Error('approval is in progress');
  const choice = input.websiteVisibility;
  if (choice !== undefined) {
    if (input.actor.role !== 'admin' || (choice !== 'Public' && choice !== 'Unlisted')) throw new ResourceValidationError('Invalid Website Visibility choice');
    if (beforePage.properties?.['Website Visibility']?.select !== null) throw new ResourceValidationError('Website Visibility is already set or unavailable. Reopen the resource.');
  }
  const visibilityPatch = choice === undefined ? {} : { 'Website Visibility': { select: { name: choice } } };
  const before = managedFields(beforePage);
  const beforeHash = await hashPage(beforePage);
  const managed = managedPayload(input.fields);
  const warning = 'Changes may already have applied; refresh before retrying';
  let patched = false;
  let readback;
  try {
    markAttempt(true);
    await notion.patch(input.id, { 'Review Status': notion.review('Under Review'), ...clearSubmission, ...managed, ...visibilityPatch });
    patched = true;
    readback = await notion.page(input.id);
  } catch (error) {
    if (!patched && error instanceof NotionError && error.status < 500) {
      if ([400, 401, 403, 404, 409, 429].includes(error.status)) markAttempt(false);
      throw error;
    }
    throw new NotionError(`Resource save not confirmed. ${warning}`);
  }
  const props = readback.properties;
  const complete = Object.entries(managed).every(([name, value]) => Array.isArray(props?.[name]?.[Object.keys(value as object)[0]]));
  if (!complete || (choice !== undefined && websiteVisibility(readback) !== choice) || reviewStatus(readback) !== 'Under Review' || props['Submitted Hash']?.rich_text?.length !== 0
      || props['Submitted By Email']?.email !== null || props['Submitted At']?.date !== null
      || !equalFields(managedFields(readback), input.fields)) {
    throw new Error(`Resource readback mismatch. ${warning}`);
  }
  const after = managedFields(readback);
  const afterHash = await hashPage(readback);
  const changed = Object.keys(input.fields).filter(key => JSON.stringify(before[key as keyof ResourceFields]) !== JSON.stringify(after[key as keyof ResourceFields]));
  if (choice !== undefined) changed.push('websiteVisibility');
  await notion.log(logProperties({ ...input, action: 'saved', beforeHash, afterHash, summary: changed.join(', ') || 'No field changes' }));
  return { id: input.id, reviewStatus: 'Under Review', hash: afterHash, fields: after, submitted: false };
}

export async function submitResource(input: BaseInput & { expectedHash: string }) {
  const notion = await checkedClient(input);
  const page = await notion.page(input.id);
  if (reviewStatus(page) !== 'Under Review') throw new Error('resource is not under review');
  requireVisibility(page);
  const hash = await hashPage(page);
  if (input.expectedHash !== hash) throw new Error('proposal hash mismatch');
  const at = new Date().toISOString();
  await notion.patch(input.id, { 'Submitted Hash': rich(hash), 'Submitted By Email': { email: input.actor.email.toLowerCase() }, 'Submitted At': { date: { start: at } } });
  const readback = await notion.page(input.id);
  const submitted = submissionMetadata(readback);
  if (!isActuallySubmitted(readback, hash) || submitted.email !== input.actor.email.toLowerCase()) throw new Error('submission readback mismatch');
  await notion.log(logProperties({ ...input, action: 'submitted', beforeHash: hash, afterHash: hash, summary: 'Submitted for approval' }));
  return { id: input.id, reviewStatus: 'Under Review', hash, submitted: true, submittedBy: submitted.email, submittedAt: submitted.at };
}

export async function requestChanges(input: BaseInput & { expectedHash: string; comment: string }) {
  if (!input.comment.trim()) throw new Error('comment is required');
  if (input.actor.role === 'editor') throw new Error('approver role required');
  const notion = await checkedClient(input);
  const page = await notion.page(input.id);
  if (reviewStatus(page) === 'Approval in Progress') throw new Error('approval is in progress');
  const hash = await hashPage(page);
  if (input.expectedHash !== hash) throw new Error('proposal hash mismatch');
  assertSubmitted(page, hash);
  await notion.patch(input.id, { 'Review Status': notion.review('Changes Requested'), ...clearSubmission });
  const readback = await notion.page(input.id);
  if (reviewStatus(readback) !== 'Changes Requested' || submissionMetadata(readback).hash) throw new Error('review state readback mismatch');
  await notion.log(logProperties({ ...input, action: 'changes requested', beforeHash: hash, afterHash: hash, summary: 'Changes requested', comment: input.comment }));
  return { id: input.id, reviewStatus: 'Changes Requested', hash };
}

async function lockSubmittedRevision(notion: Awaited<ReturnType<typeof checkedClient>>, input: BaseInput & { expectedHash: string }) {
  const proposal = await notion.page(input.id);
  if (reviewStatus(proposal) !== 'Under Review') throw new Error('resource is not under review');
  const hash = await hashPage(proposal);
  if (input.expectedHash !== hash) throw new Error('proposal hash mismatch');
  const submitted = assertSubmitted(proposal, hash);
  await notion.patch(input.id, { 'Review Status': notion.review('Approval in Progress') });
  const locked = await notion.page(input.id);
  const lockedHash = await hashPage(locked);
  const lockedSubmission = submissionMetadata(locked);
  if (reviewStatus(locked) !== 'Approval in Progress' || lockedHash !== hash || lockedSubmission.hash !== submitted.hash || lockedSubmission.email !== submitted.email || lockedSubmission.at !== submitted.at) {
    try { await notion.patch(input.id, { 'Review Status': notion.review('Under Review') }); } catch { /* retain original conflict */ }
    throw new Error('submitted revision changed during approval');
  }
  return { hash, submittedBy: submitted.email, revision: publicationRevision(locked) };
}

export interface PublicationResult { dispatched: boolean; traceId: string; workflowUrl?: string; error?: string }
async function dispatchImport(env: Env, fetcher: typeof fetch): Promise<PublicationResult> {
  const traceId = crypto.randomUUID();
  if (!env.GITHUB_TOKEN || !env.GITHUB_OWNER || !env.GITHUB_REPO || !env.GITHUB_WORKFLOW) return { dispatched: false, traceId, error: 'GitHub publishing is not configured' };
  const url = `https://api.github.com/repos/${env.GITHUB_OWNER}/${env.GITHUB_REPO}/actions/workflows/${encodeURIComponent(env.GITHUB_WORKFLOW)}/dispatches`;
  try {
    const response = await fetcher(url, { method: 'POST', headers: { Authorization: `Bearer ${env.GITHUB_TOKEN}`, Accept: 'application/vnd.github+json', 'User-Agent': 'owairoa-resource-editor' }, body: JSON.stringify({ ref: 'main', inputs: { publication_trace_id: traceId } }) });
    if (!response.ok) throw new Error(`GitHub returned ${response.status}`);
    return { dispatched: true, traceId, workflowUrl: `https://github.com/${env.GITHUB_OWNER}/${env.GITHUB_REPO}/actions/workflows/${env.GITHUB_WORKFLOW}?query=${encodeURIComponent(traceId)}` };
  } catch (caught) {
    return { dispatched: false, traceId, error: caught instanceof Error ? caught.message : 'dispatch failed' };
  }
}

export async function approveResource(input: BaseInput & { expectedHash: string; reason: string }) {
  if (input.actor.role === 'editor') throw new Error('approver role required');
  const notion = await checkedClient(input);
  const initial = await notion.page(input.id);
  requireVisibility(initial);
  const submitted = submissionMetadata(initial);
  if (submitted.email === input.actor.email.toLowerCase()) {
    if (input.actor.role !== 'admin') throw new Error('self-approval is not allowed');
    if (!input.reason.trim()) throw new Error('admin self-approval reason is required');
  }
  const { hash, submittedBy } = await lockSubmittedRevision(notion, input);
  if (submittedBy === input.actor.email.toLowerCase()) {
    if (input.actor.role !== 'admin') {
      await notion.patch(input.id, { 'Review Status': notion.review('Under Review') });
      throw new Error('self-approval is not allowed');
    }
    if (!input.reason.trim()) {
      await notion.patch(input.id, { 'Review Status': notion.review('Under Review') });
      throw new Error('admin self-approval reason is required');
    }
  }
  try {
    await notion.patch(input.id, { 'Review Status': notion.review('Approved') });
    const approved = await notion.page(input.id);
    if (reviewStatus(approved) !== 'Approved' || await hashPage(approved) !== hash || submissionMetadata(approved).hash !== hash) {
      await notion.patch(input.id, { 'Review Status': notion.review('Under Review'), ...clearSubmission });
      throw new Error('approval readback mismatch');
    }
  } catch (caught) {
    try {
      const current = await notion.page(input.id);
      const validApproved = reviewStatus(current) === 'Approved' && await hashPage(current) === hash && submissionMetadata(current).hash === hash;
      if (!validApproved) {
        const clear = reviewStatus(current) === 'Approved' ? clearSubmission : {};
        await notion.patch(input.id, { 'Review Status': notion.review('Under Review'), ...clear });
      } else {
        await notion.log(logProperties({ ...input, action: 'approved', beforeHash: hash, afterHash: hash, summary: 'Approved for publishing', comment: input.reason }));
        return { id: input.id, reviewStatus: 'Approved', hash, publication: await dispatchImport(input.env, input.fetcher ?? fetch) };
      }
    } catch { /* importer hash verification remains the final fail-closed guard */ }
    throw caught;
  }
  await notion.log(logProperties({ ...input, action: 'approved', beforeHash: hash, afterHash: hash, summary: 'Approved for publishing', comment: input.reason }));
  return { id: input.id, reviewStatus: 'Approved', hash, publication: await dispatchImport(input.env, input.fetcher ?? fetch) };
}

export async function approveUnpublish(input: BaseInput & { expectedHash: string; reason: string }) {
  if (input.actor.role === 'editor') throw new Error('approver role required');
  if (!input.reason.trim()) throw new Error('unpublish reason is required');
  const notion = await checkedClient(input);
  const initial = await notion.page(input.id);
  if (!['Public', 'Unlisted'].includes(websiteVisibility(initial))) throw new Error('only a published resource can be unpublished');
  const initialSubmission = submissionMetadata(initial);
  if (initialSubmission.email === input.actor.email.toLowerCase()) {
    if (input.actor.role !== 'admin') throw new Error('self-approval is not allowed');
    if (!input.reason.trim()) throw new Error('admin self-approval reason is required');
  }
  const originalVisibility = websiteVisibility(initial);
  const { hash, submittedBy, revision } = await lockSubmittedRevision(notion, input);
  if (submittedBy === input.actor.email.toLowerCase()) {
    if (input.actor.role !== 'admin') {
      await notion.patch(input.id, { 'Review Status': notion.review('Under Review') });
      throw new Error('self-approval is not allowed');
    }
    if (!input.reason.trim()) {
      await notion.patch(input.id, { 'Review Status': notion.review('Under Review') });
      throw new Error('admin self-approval reason is required');
    }
  }
  const finalHash = await hashFields({ ...revision, websiteVisibility: 'Draft' });
  try {
    await notion.patch(input.id, {
      'Review Status': notion.review('Approved for Unpublishing'),
      'Website Visibility': { select: { name: 'Draft' } },
      'Submitted Hash': rich(finalHash),
    });
    const readback = await notion.page(input.id);
    if (reviewStatus(readback) !== 'Approved for Unpublishing' || websiteVisibility(readback) !== 'Draft' || await hashPage(readback) !== finalHash || submissionMetadata(readback).hash !== finalHash) {
      await notion.patch(input.id, { 'Review Status': notion.review('Under Review'), 'Website Visibility': { select: { name: originalVisibility } }, 'Submitted Hash': rich(hash) });
      throw new Error('unpublish readback mismatch');
    }
  } catch (caught) {
    try {
      const current = await notion.page(input.id);
      const validTerminal = reviewStatus(current) === 'Approved for Unpublishing' && await hashPage(current) === finalHash && submissionMetadata(current).hash === finalHash;
      if (!validTerminal) await notion.patch(input.id, { 'Review Status': notion.review('Under Review'), 'Website Visibility': { select: { name: originalVisibility } }, 'Submitted Hash': rich(hash) });
      else {
        await notion.log(logProperties({ ...input, action: 'unpublish approved', beforeHash: hash, afterHash: finalHash, summary: 'Approved for unpublishing', comment: input.reason }));
        return { id: input.id, reviewStatus: 'Approved for Unpublishing', hash: finalHash, publication: await dispatchImport(input.env, input.fetcher ?? fetch) };
      }
    } catch { /* importer hash verification remains the final fail-closed guard */ }
    throw caught;
  }
  await notion.log(logProperties({ ...input, action: 'unpublish approved', beforeHash: hash, afterHash: finalHash, summary: 'Approved for unpublishing', comment: input.reason }));
  return { id: input.id, reviewStatus: 'Approved for Unpublishing', hash: finalHash, publication: await dispatchImport(input.env, input.fetcher ?? fetch) };
}

export async function publishResource(input: BaseInput) {
  if (input.actor.role === 'editor') throw new Error('approver role required');
  const notion = await checkedClient(input);
  const page = await notion.page(input.id);
  if (!['Approved', 'Approved for Unpublishing'].includes(reviewStatus(page))) throw new Error('resource is not approved for publication');
  const hash = await hashPage(page);
  if (submissionMetadata(page).hash !== hash) throw new Error('approved revision hash mismatch');
  const publication = await dispatchImport(input.env, input.fetcher ?? fetch);
  if (publication.dispatched) await notion.log(logProperties({ ...input, action: 'published', beforeHash: hash, afterHash: hash, summary: `Publishing dispatched: ${publication.traceId}` }));
  return { id: input.id, reviewStatus: reviewStatus(page), hash, publication };
}