import { CatalogError, catalogRecord } from './catalog-workflow';
import { readCatalog } from './catalog';
import { fetchTeamJwks, resolveRole, verifyAccessJwt, type Role } from './auth';
import { isActuallySubmitted, managedFields, NotionClient, NotionError, publicationRevision, resourceMetadata, reviewStatus, submissionMetadata } from './notion';
import type { Actor, Env } from './types';
import { approveResource, approveUnpublish, hashFields, publishResource, requestChanges, ResourceValidationError, saveResource, submitResource } from './workflows';

const MAX_BODY = 64 * 1024;
const SECURITY_HEADERS: Record<string, string> = {
  'Cache-Control': 'no-store',
  'Content-Security-Policy': "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'",
  'Referrer-Policy': 'no-referrer',
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
};

function withSecurity(response: Response): Response {
  const secured = new Response(response.body, response);
  for (const [name, value] of Object.entries(SECURITY_HEADERS)) secured.headers.set(name, value);
  return secured;
}

function json(value: unknown, status = 200): Response {
  return withSecurity(new Response(JSON.stringify(value), { status, headers: { 'Content-Type': 'application/json; charset=utf-8' } }));
}

function error(message: string, status: number): Response { return json({ error: message }, status); }

async function actorFor(request: Request, env: Env, fetcher: typeof fetch): Promise<Actor> {
  let email = '';
  const bypass = env.LOCAL_TEST_BYPASS === 'true';
  if (bypass && (env.ENVIRONMENT === 'test' || env.ENVIRONMENT === 'development')) {
    email = request.headers.get('X-Local-Test-Email')?.trim().toLowerCase() ?? '';
  } else {
    const token = request.headers.get('Cf-Access-Jwt-Assertion');
    if (!token) throw new HttpError(401, 'authentication required');
    const identity = await verifyAccessJwt(token, { teamDomain: env.ACCESS_TEAM_DOMAIN, audience: env.ACCESS_AUD, jwks: await fetchTeamJwks(env.ACCESS_TEAM_DOMAIN, fetcher) });
    email = identity.email;
    // Only verified identities admitted by this application's Access policy inherit Editor.
    return { email, role: resolveRole(email, env.ROLE_CONFIG_JSON) ?? 'editor' };
  }
  if (!email) throw new HttpError(401, 'authentication required');
  const role = resolveRole(email, env.ROLE_CONFIG_JSON);
  if (!role) throw new HttpError(403, 'This email has no editor role. Sign out and try your invited email, or ask an admin to check your access.');
  return { email, role };
}

class HttpError extends Error { constructor(readonly status: number, message: string) { super(message); } }

function requireWriteGuards(request: Request, env: Env): void {
  if (request.headers.get('Origin') !== env.APP_ORIGIN) throw new HttpError(403, 'invalid origin');
  if (!request.headers.get('Content-Type')?.toLowerCase().startsWith('application/json')) throw new HttpError(415, 'application/json is required');
  const length = Number(request.headers.get('Content-Length') ?? 0);
  if (length > MAX_BODY) throw new HttpError(413, 'request body is too large');
  if (!request.headers.get('Idempotency-Key')?.trim()) throw new HttpError(400, 'idempotency key is required');
}

async function readJson(request: Request): Promise<any> {
  const text = await request.text();
  if (new TextEncoder().encode(text).byteLength > MAX_BODY) throw new HttpError(413, 'request body is too large');
  try { return JSON.parse(text); } catch { throw new HttpError(400, 'invalid JSON'); }
}

async function resourceView(page: any) {
  const fields = managedFields(page);
  const hash = await hashFields(publicationRevision(page));
  return { id: page.id, name: fields.name, englishTitle: fields.englishTitle, summary: fields.summary, tags: fields.tags, reviewStatus: reviewStatus(page), submitted: isActuallySubmitted(page, hash) };
}

function yamlScalar(front: string, key: string): string {
  const match = front.match(new RegExp(`^${key}:\\s*(.*)$`, 'm'));
  if (!match) return '';
  const value = match[1].trim();
  if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
    try { return JSON.parse(value); } catch { return value.slice(1, -1); }
  }
  return value === 'null' ? '' : value;
}

function yamlList(front: string, key: string): string[] {
  const value = yamlScalar(front, key);
  if (!value) {
    const block = front.match(new RegExp(`^${key}:\\s*\\n((?:\\s+-\\s+.*(?:\\n|$))+)`, 'm'));
    if (block) return block[1].split(/\r?\n/).map(line => line.replace(/^\s*-\s+/, '').trim().replace(/^['"]|['"]$/g, '')).filter(Boolean);
  }
  if (!value.startsWith('[') || !value.endsWith(']')) return value ? [value] : [];
  try { return JSON.parse(value.replace(/'/g, '"')); } catch { return value.slice(1, -1).split(',').map(item => item.trim().replace(/^['"]|['"]$/g, '')).filter(Boolean); }
}

function parseApprovedResource(markdown: string) {
  const match = markdown.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/);
  if (!match) throw new Error('approved Resource file has invalid front matter');
  const front = match[1];
  return {
    name: yamlScalar(front, 'title'), englishTitle: yamlScalar(front, 'title_en'), summary: yamlScalar(front, 'summary'),
    websiteDescription: yamlScalar(front, 'seo_description'), keywords: yamlScalar(front, 'keywords'),
    tags: yamlList(front, 'tags'), websiteBodyMarkdown: match[2], websitePath: '', websiteSlug: yamlScalar(front, 'slug'),
    websiteVisibility: yamlScalar(front, 'website_visibility'), featured: yamlScalar(front, 'featured') === 'true',
    displayOrder: Number.isFinite(Number(yamlScalar(front, 'order'))) ? Number(yamlScalar(front, 'order')) : null,
  };
}

async function approvedSnapshot(page: any, env: Env, fetcher: typeof fetch) {
  const path = resourceMetadata(page).path;
  if (!path) return null;
  if (path.startsWith('/') || path.includes('..') || path.includes('\\') || !/^[A-Za-z0-9._/-]+\.md$/.test(path)) throw new Error('unsafe Website Path');
  if (!env.GITHUB_OWNER || !env.GITHUB_REPO) {
    if (env.ENVIRONMENT === 'production') throw new Error('approved comparison is not configured');
    return null;
  }
  const url = `https://api.github.com/repos/${env.GITHUB_OWNER}/${env.GITHUB_REPO}/contents/_resources/${path.split('/').map(encodeURIComponent).join('/')}?ref=main`;
  const publicSite = `${env.GITHUB_OWNER}/${env.GITHUB_REPO}`.toLowerCase() === 'standen-home/owairoawhanau-site';
  const requestSnapshot = () => fetcher(url, { headers: { Accept: 'application/vnd.github.raw+json', 'User-Agent': 'owairoa-resource-editor', ...(env.GITHUB_TOKEN ? { Authorization: `Bearer ${env.GITHUB_TOKEN}` } : {}) } });
  const response = await requestSnapshot().catch(() => null);
  if (response?.ok) {
    try { return parseApprovedResource(await response.text()); }
    catch { if (!publicSite) throw new Error('invalid approved comparison'); }
  }
  if (publicSite) {
    // Only this public repository; never forward auth headers to the raw host.
    const file = path.split('/').map(encodeURIComponent).join('/');
    const raw = await fetcher(`https://raw.githubusercontent.com/Standen-Home/owairoawhanau-site/main/_resources/${file}`, { redirect: 'error', cache: 'no-store' });
    if (response?.status === 404 && raw.status === 404) return null;
    if (!raw.ok) throw new Error('approved comparison failed');
    return parseApprovedResource(await raw.text());
  }
  if (response?.status === 404) return null;
  throw new Error('approved comparison failed');
}

function roleAtLeast(role: Role, minimum: 'approver'): boolean { return role === 'approver' || role === 'admin'; }

interface Dependencies { fetcher?: typeof fetch }
interface App { fetch(request: Request, env: Env, ctx?: ExecutionContext): Promise<Response> }

export function createApp(dependencies: Dependencies = {}): App {
  const fetcher = dependencies.fetcher ?? fetch;
  const completed = new Map<string, { status: number; headers: [string, string][]; body: string }>();
  const pending = new Map<string, Promise<{ status: number; headers: [string, string][]; body: string }>>();

  async function performWrite(key: string, operation: () => Promise<Response>): Promise<Response> {
    const cached = completed.get(key);
    if (cached) return new Response(cached.body, { status: cached.status, headers: cached.headers });
    let active = pending.get(key);
    if (!active) {
      active = (async () => {
        const response = await operation();
        const body = await response.text();
        const stored = { status: response.status, headers: [...response.headers.entries()] as [string, string][], body };
        if (response.status < 500) {
          completed.set(key, stored);
          if (completed.size > 500) completed.delete(completed.keys().next().value as string);
        }
        return stored;
      })();
      pending.set(key, active);
    }
    try {
      const stored = await active;
      return new Response(stored.body, { status: stored.status, headers: stored.headers });
    } finally { pending.delete(key); }
  }

  async function route(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    if (!url.pathname.startsWith('/api/')) {
      if (env.ASSETS) return withSecurity(await env.ASSETS.fetch(request));
      return error('not found', 404);
    }
    const actor = await actorFor(request, env, fetcher);
    const notion = new NotionClient(env, fetcher);

    if (url.pathname.startsWith('/api/catalog/')) {
      if (request.method !== 'GET' && actor.role !== 'admin') return error('access denied', 403);
      const id = url.pathname.slice('/api/catalog/'.length).toLowerCase();
      if (url.search || !/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(id)) return error('invalid catalog ID', 400);
      if (!['GET', 'POST'].includes(request.method)) return error('method not allowed', 405);
      let body;
      if (request.method === 'POST') {
        if (request.headers.get('Origin') !== env.APP_ORIGIN) return error('invalid origin', 403);
        if (request.headers.get('Content-Type')?.split(';')[0].trim().toLowerCase() !== 'application/json') return error('application/json is required', 415);
        body = await readJson(request);
        if (!body || (request.headers.has('Idempotency-Key') && request.headers.get('Idempotency-Key') !== body.key)) return error('invalid request', 400);
      }
      try { return json(await catalogRecord(id, notion, actor, env, fetcher, body)); }
      catch (caught) {
        if (caught instanceof CatalogError) return error(caught.message, caught.status);
        return error('Catalog operation could not be confirmed. Refresh before retrying.', 502);
      }
    }

    if (request.method === 'GET' && url.pathname === '/api/catalog') {
      if (url.search) return error('unexpected parameters', 400);
      try { return json(await readCatalog(notion)); }
      catch { return error('Catalog unavailable', 502); }
    }

    if (request.method === 'GET' && url.pathname === '/api/resources') {
      const query = url.searchParams.get('q')?.trim();
      const payload = query ? { filter: { property: 'Name', title: { contains: query } } } : {};
      const result = await notion.query(payload);
      return json({ resources: await Promise.all((result.results ?? []).map(resourceView)), hasMore: Boolean(result.has_more), nextCursor: result.next_cursor ?? null, actor });
    }

    const detail = url.pathname.match(/^\/api\/resources\/([^/]+)$/);
    if (request.method === 'GET' && detail) {
      let page;
      try { page = await notion.page(decodeURIComponent(detail[1])); }
      catch { return error('Notion could not load this resource. Refresh the resource list and try again.', 502); }
      const proposed = managedFields(page);
      let approved = null;
      if (url.searchParams.get('view') !== 'edit') {
        try { approved = await approvedSnapshot(page, env, fetcher); }
        catch { return error('GitHub could not load the website comparison. Retry Review later. You can still open Edit.', 502); }
      }
      const proposedRevision = publicationRevision(page);
      if (approved) approved.websitePath = resourceMetadata(page).path;
      const changedFields = approved ? Object.keys(proposedRevision).filter(key => JSON.stringify(proposedRevision[key as keyof typeof proposedRevision]) !== JSON.stringify(approved[key as keyof typeof approved])) : Object.keys(proposedRevision);
      const hash = await hashFields(proposedRevision);
      const slug = resourceMetadata(page).slug;
      return json({ id: page.id, fields: proposed, proposed: proposedRevision, approved, changedFields, hash, reviewStatus: reviewStatus(page), submitted: isActuallySubmitted(page, hash), submission: submissionMetadata(page), publicUrl: `${env.PUBLIC_SITE_BASE_URL.replace(/\/$/, '')}/resources/${encodeURIComponent(slug)}/` });
    }

    if (!['PATCH', 'POST'].includes(request.method)) return error('not found', 404);
    requireWriteGuards(request, env);
    const body = await readJson(request);
    if (body?.websiteVisibility !== undefined && actor.role !== 'admin') throw new HttpError(403, 'Only admins can set Website Visibility');
    const protectedAction = url.pathname.match(/^\/api\/resources\/[^/]+\/(request-changes|approve|approve-unpublish|publish)$/);
    if (protectedAction && !roleAtLeast(actor.role, 'approver')) throw new HttpError(403, 'approver role required');
    // Use the same payload-bound key for pending, completed and edit-log lookups.
    const idempotencyKey = await hashFields([request.headers.get('Idempotency-Key')!.trim(), body]);
    const requestId = crypto.randomUUID();
    const idempotency = `${actor.email}:${request.method}:${url.pathname}:${idempotencyKey}`;
    const save = url.pathname.match(/^\/api\/resources\/([^/]+)$/);
    const action = url.pathname.match(/^\/api\/resources\/([^/]+)\/(submit|request-changes|approve|approve-unpublish|publish)$/);
    if (!(request.method === 'PATCH' && save) && !action) return error('not found', 404);
    const resourceId = decodeURIComponent((save ?? action)![1]);
    const completedAction = save ? 'saved' : ({ submit: 'submitted', 'request-changes': 'changes requested', approve: 'approved', 'approve-unpublish': 'unpublish approved', publish: 'published' } as const)[action![2] as 'submit' | 'request-changes' | 'approve' | 'approve-unpublish' | 'publish'];
    return performWrite(idempotency, async () => {
      if (await notion.operationCompleted(idempotencyKey, actor.email, completedAction, resourceId)) return json({ replayed: true, refreshRequired: true });
      if (request.method === 'PATCH' && save) return json(await saveResource({ id: resourceId, fields: body?.fields, websiteVisibility: body?.websiteVisibility, actor, env, fetcher, idempotencyKey, requestId }));
      const id = resourceId;
      if (action![2] === 'submit') return json(await submitResource({ id, expectedHash: body.expectedHash, actor, env, fetcher, idempotencyKey, requestId }));
      if (action![2] === 'request-changes') return json(await requestChanges({ id, expectedHash: body.expectedHash, comment: body.comment ?? '', actor, env, fetcher, idempotencyKey, requestId }));
      if (action![2] === 'approve') return json(await approveResource({ id, expectedHash: body.expectedHash, reason: body.reason ?? '', actor, env, fetcher, idempotencyKey, requestId }));
      if (action![2] === 'approve-unpublish') return json(await approveUnpublish({ id, expectedHash: body.expectedHash, reason: body.reason ?? '', actor, env, fetcher, idempotencyKey, requestId }));
      return json(await publishResource({ id, actor, env, fetcher, idempotencyKey, requestId }));
    }).catch(caught => {
      if (caught instanceof ResourceValidationError) return error(caught.message, 400);
      if (caught instanceof NotionError) return error(caught.message, caught.status === 503 ? 503 : 502);
      throw caught;
    });
  }

  return {
    async fetch(request, env) {
      try { return withSecurity(await route(request, env)); }
      catch (caught) {
        if (caught instanceof HttpError) return error(caught.message, caught.status);
        const message = caught instanceof Error ? caught.message : 'request failed';
        const safe = /schema|readback|state|hash|under review|comment|required|managed|self-approval|reason/i.test(message) ? message : 'request failed';
        const status = /schema|readback|state|hash|under review|self-approval/i.test(message) ? 409 : /required|managed|comment|reason/i.test(message) ? 400 : 502;
        return error(safe, status);
      }
    },
  };
}
