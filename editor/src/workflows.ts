import { assertResourceSchema, managedFields, managedPayload, NotionClient, reviewStatus } from './notion';
import type { Actor, Env, ResourceFields } from './types';

interface BaseInput { id: string; actor: Actor; env: Env; fetcher?: typeof fetch }

const rich = (value: string) => ({ rich_text: value ? [{ type: 'text', text: { content: value } }] : [] });
const title = (value: string) => ({ title: [{ type: 'text', text: { content: value } }] });

export async function hashFields(fields: ResourceFields): Promise<string> {
  const bytes = new TextEncoder().encode(JSON.stringify(fields));
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
  return [...digest].map((value) => value.toString(16).padStart(2, '0')).join('');
}

function equalFields(left: ResourceFields, right: ResourceFields): boolean {
  return JSON.stringify(left) === JSON.stringify(right);
}

function logProperties(input: {
  id: string; actor: Actor; action: string; beforeHash: string; afterHash: string; summary: string; comment?: string;
}) {
  return {
    Action: title(input.action),
    Resource: { relation: [{ id: input.id }] },
    'Actor Email': { email: input.actor.email },
    'Actor Role': { select: { name: input.actor.role } },
    Timestamp: { date: { start: new Date().toISOString() } },
    'Before Hash': rich(input.beforeHash),
    'After Hash': rich(input.afterHash),
    'Change Summary': rich(input.summary),
    Comment: rich(input.comment ?? ''),
  };
}

function validateFields(fields: ResourceFields): void {
  const keys = Object.keys(fields).sort();
  const expected = ['englishTitle', 'keywords', 'name', 'summary', 'tags', 'websiteBodyMarkdown', 'websiteDescription'];
  if (JSON.stringify(keys) !== JSON.stringify(expected)) throw new Error('only managed resource fields may be written');
  if (!fields.name.trim()) throw new Error('name is required');
  if (!Array.isArray(fields.tags) || Object.values(fields).some((value) => typeof value !== 'string' && !Array.isArray(value))) {
    throw new Error('invalid resource fields');
  }
}

export async function saveResource(input: BaseInput & { fields: ResourceFields }) {
  validateFields(input.fields);
  const notion = new NotionClient(input.env, input.fetcher);
  assertResourceSchema(await notion.schema());
  const beforePage = await notion.page(input.id);
  const before = managedFields(beforePage);
  const beforeHash = await hashFields(before);

  await notion.patch(input.id, { 'Review Status': { status: { name: 'Under Review' } } });
  const held = await notion.page(input.id);
  if (reviewStatus(held) !== 'Under Review') throw new Error('review state readback mismatch');

  await notion.patch(input.id, managedPayload(input.fields));
  const readback = await notion.page(input.id);
  const after = managedFields(readback);
  if (!equalFields(after, input.fields)) throw new Error('managed field readback mismatch');
  const afterHash = await hashFields(after);
  const changed = Object.keys(input.fields).filter((key) => JSON.stringify(before[key as keyof ResourceFields]) !== JSON.stringify(after[key as keyof ResourceFields]));
  await notion.log(logProperties({ id: input.id, actor: input.actor, action: 'saved', beforeHash, afterHash, summary: changed.join(', ') || 'No field changes' }));
  return { id: input.id, reviewStatus: 'Under Review', hash: afterHash, fields: after };
}

export async function submitResource(input: BaseInput & { expectedHash: string }) {
  const notion = new NotionClient(input.env, input.fetcher);
  assertResourceSchema(await notion.schema());
  const page = await notion.page(input.id);
  if (reviewStatus(page) !== 'Under Review') throw new Error('resource is not under review');
  const fields = managedFields(page);
  const hash = await hashFields(fields);
  if (input.expectedHash !== hash) throw new Error('proposal hash mismatch');
  await notion.log(logProperties({ id: input.id, actor: input.actor, action: 'submitted', beforeHash: hash, afterHash: hash, summary: 'Submitted for approval' }));
  return { id: input.id, reviewStatus: 'Under Review', hash };
}

export async function requestChanges(input: BaseInput & { comment: string }) {
  if (!input.comment.trim()) throw new Error('comment is required');
  if (input.actor.role === 'editor') throw new Error('approver role required');
  const notion = new NotionClient(input.env, input.fetcher);
  assertResourceSchema(await notion.schema());
  const page = await notion.page(input.id);
  const fields = managedFields(page);
  const hash = await hashFields(fields);
  await notion.patch(input.id, { 'Review Status': { status: { name: 'Changes Requested' } } });
  const readback = await notion.page(input.id);
  if (reviewStatus(readback) !== 'Changes Requested') throw new Error('review state readback mismatch');
  await notion.log(logProperties({ id: input.id, actor: input.actor, action: 'changes requested', beforeHash: hash, afterHash: hash, summary: 'Changes requested', comment: input.comment }));
  return { id: input.id, reviewStatus: 'Changes Requested', hash };
}

function lastEditor(page: any): string {
  const property = page?.properties?.['Last Edited By Email'];
  return String(property?.email ?? property?.rich_text?.[0]?.plain_text ?? '').toLowerCase();
}

async function proposalAuthor(notion: NotionClient, page: any, id: string): Promise<string> {
  const embedded = lastEditor(page);
  if (embedded) return embedded;
  const logs = await notion.queryLogs({
    filter: { and: [
      { property: 'Resource', relation: { contains: id } },
      { property: 'Action', title: { equals: 'submitted' } },
    ] },
    sorts: [{ property: 'Timestamp', direction: 'descending' }],
    page_size: 1,
  });
  const property = logs?.results?.[0]?.properties?.['Actor Email'];
  return String(property?.email ?? property?.rich_text?.[0]?.plain_text ?? '').toLowerCase();
}

async function dispatchImport(env: Env, fetcher: typeof fetch): Promise<{ dispatched: boolean; url?: string }> {
  if (!env.GITHUB_TOKEN || !env.GITHUB_OWNER || !env.GITHUB_REPO || !env.GITHUB_WORKFLOW) return { dispatched: false };
  const url = `https://api.github.com/repos/${env.GITHUB_OWNER}/${env.GITHUB_REPO}/actions/workflows/${env.GITHUB_WORKFLOW}/dispatches`;
  const response = await fetcher(url, { method: 'POST', headers: { Authorization: `Bearer ${env.GITHUB_TOKEN}`, Accept: 'application/vnd.github+json', 'User-Agent': 'owairoa-resource-editor' }, body: JSON.stringify({ ref: 'main' }) });
  if (!response.ok) throw new Error(`import dispatch failed (${response.status})`);
  return { dispatched: true, url: `https://github.com/${env.GITHUB_OWNER}/${env.GITHUB_REPO}/actions/workflows/${env.GITHUB_WORKFLOW}` };
}

export async function approveResource(input: BaseInput & { expectedHash: string; reason: string }) {
  if (input.actor.role === 'editor') throw new Error('approver role required');
  const notion = new NotionClient(input.env, input.fetcher);
  assertResourceSchema(await notion.schema());
  const proposal = await notion.page(input.id);
  if (reviewStatus(proposal) !== 'Under Review') throw new Error('resource is not under review');
  const author = await proposalAuthor(notion, proposal, input.id);
  if (author && author === input.actor.email.toLowerCase()) {
    if (input.actor.role !== 'admin') throw new Error('self-approval is not allowed');
    if (!input.reason.trim()) throw new Error('admin self-approval reason is required');
  }
  const fields = managedFields(proposal);
  const hash = await hashFields(fields);
  if (input.expectedHash !== 'any' && input.expectedHash !== hash) throw new Error('proposal hash mismatch');
  await notion.log(logProperties({ id: input.id, actor: input.actor, action: 'approve intent', beforeHash: hash, afterHash: hash, summary: 'Approval started', comment: input.reason }));
  await notion.patch(input.id, { 'Review Status': { status: { name: 'Approved' } } });
  const approved = await notion.page(input.id);
  if (reviewStatus(approved) !== 'Approved') throw new Error('approval readback mismatch');
  await notion.log(logProperties({ id: input.id, actor: input.actor, action: 'approved', beforeHash: hash, afterHash: hash, summary: 'Approved for publishing', comment: input.reason }));
  const run = await dispatchImport(input.env, input.fetcher ?? fetch);
  return { id: input.id, reviewStatus: 'Approved', hash, run };
}

export async function approveUnpublish(input: BaseInput & { reason: string }) {
  if (input.actor.role === 'editor') throw new Error('approver role required');
  if (!input.reason.trim()) throw new Error('unpublish reason is required');
  const notion = new NotionClient(input.env, input.fetcher);
  assertResourceSchema(await notion.schema());
  const page = await notion.page(input.id);
  const fields = managedFields(page);
  const hash = await hashFields(fields);
  await notion.log(logProperties({ id: input.id, actor: input.actor, action: 'unpublish intent', beforeHash: hash, afterHash: hash, summary: 'Approved for unpublishing', comment: input.reason }));
  await notion.patch(input.id, { 'Review Status': { status: { name: 'Approved for Unpublishing' } } });
  const readback = await notion.page(input.id);
  if (reviewStatus(readback) !== 'Approved for Unpublishing') throw new Error('unpublish readback mismatch');
  await notion.log(logProperties({ id: input.id, actor: input.actor, action: 'unpublish approved', beforeHash: hash, afterHash: hash, summary: 'Approved for unpublishing', comment: input.reason }));
  return { id: input.id, reviewStatus: 'Approved for Unpublishing', hash, run: await dispatchImport(input.env, input.fetcher ?? fetch) };
}
