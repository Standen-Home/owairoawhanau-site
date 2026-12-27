import { fetchTeamJwks, resolveRole, verifyAccessJwt, type Role } from './auth';
import { managedFields, NotionClient, reviewStatus } from './notion';
import type { Actor, Env } from './types';
import { approveResource, approveUnpublish, requestChanges, saveResource, submitResource } from './workflows';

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
  }
  if (!email) throw new HttpError(401, 'authentication required');
  const role = resolveRole(email, env.ROLE_CONFIG_JSON);
  if (!role) throw new HttpError(403, 'access denied');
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

function resourceView(page: any) {
  const fields = managedFields(page);
  return { id: page.id, name: fields.name, englishTitle: fields.englishTitle, summary: fields.summary, tags: fields.tags, reviewStatus: reviewStatus(page) };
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

    if (request.method === 'GET' && url.pathname === '/api/resources') {
      const query = url.searchParams.get('q')?.trim();
      const payload = query ? { filter: { property: 'Name', title: { contains: query } } } : {};
      const result = await notion.query(payload);
      return json({ resources: (result.results ?? []).map(resourceView), hasMore: Boolean(result.has_more), nextCursor: result.next_cursor ?? null, actor });
    }

    const detail = url.pathname.match(/^\/api\/resources\/([^/]+)$/);
    if (request.method === 'GET' && detail) {
      const page = await notion.page(decodeURIComponent(detail[1]));
      return json({ id: page.id, fields: managedFields(page), reviewStatus: reviewStatus(page), publicUrl: `${env.PUBLIC_SITE_BASE_URL.replace(/\/$/, '')}/resources/` });
    }

    if (!['PATCH', 'POST'].includes(request.method)) return error('not found', 404);
    requireWriteGuards(request, env);
    const body = await readJson(request);
    const idempotency = `${actor.email}:${request.method}:${url.pathname}:${request.headers.get('Idempotency-Key')}`;
    return performWrite(idempotency, async () => {
      const save = url.pathname.match(/^\/api\/resources\/([^/]+)$/);
      if (request.method === 'PATCH' && save) return json(await saveResource({ id: decodeURIComponent(save[1]), fields: body.fields, actor, env, fetcher }));
      const action = url.pathname.match(/^\/api\/resources\/([^/]+)\/(submit|request-changes|approve|approve-unpublish)$/);
      if (!action) return error('not found', 404);
      const id = decodeURIComponent(action[1]);
      if (action[2] === 'submit') return json(await submitResource({ id, expectedHash: body.expectedHash, actor, env, fetcher }));
      if (!roleAtLeast(actor.role, 'approver')) throw new HttpError(403, 'approver role required');
      if (action[2] === 'request-changes') return json(await requestChanges({ id, comment: body.comment ?? '', actor, env, fetcher }));
      if (action[2] === 'approve') return json(await approveResource({ id, expectedHash: body.expectedHash, reason: body.reason ?? '', actor, env, fetcher }));
      return json(await approveUnpublish({ id, reason: body.reason ?? '', actor, env, fetcher }));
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
