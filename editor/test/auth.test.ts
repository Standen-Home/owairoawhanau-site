import { describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import type { Env } from '../src/types';
import { resolveRole, verifyAccessJwt } from '../src/auth';

const encoder = new TextEncoder();
const b64url = (value: Uint8Array | string) => {
  const bytes = typeof value === 'string' ? encoder.encode(value) : value;
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/=/g, '').replace(/\+/g, '-').replace(/\//g, '_');
};

async function fixture(overrides: Record<string, unknown> = {}, signingKey?: CryptoKey) {
  const pair = await crypto.subtle.generateKey({ name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' }, true, ['sign', 'verify']);
  const key = signingKey ?? pair.privateKey;
  const jwk = Object.assign(await crypto.subtle.exportKey('jwk', pair.publicKey), { kid: 'key-1' });
  const now = Math.floor(Date.now() / 1000);
  const payload = { iss: 'https://team.cloudflareaccess.com', aud: ['aud-1'], email: 'Editor@Example.com', exp: now + 300, iat: now - 5, ...overrides };
  const head = b64url(JSON.stringify({ alg: 'RS256', typ: 'JWT', kid: 'key-1' }));
  const body = b64url(JSON.stringify(payload));
  const signature = await crypto.subtle.sign('RSASSA-PKCS1-v1_5', key, encoder.encode(`${head}.${body}`));
  return { token: `${head}.${body}.${b64url(new Uint8Array(signature))}`, jwks: { keys: [jwk] } };
}

describe('Cloudflare Access authentication', () => {
  it('defaults verified Access users to editor while preserving explicit elevated roles', async () => {
    const { token, jwks } = await fixture({ email: 'Volunteer@example.com' });
    const app = createApp({ fetcher: async url => String(url).endsWith('/certs')
      ? Response.json(jwks) : Response.json({ results: [], has_more: false }) });
    const env: Env = {
      APP_ORIGIN: 'https://editor.example.com', ACCESS_TEAM_DOMAIN: 'team.cloudflareaccess.com', ACCESS_AUD: 'aud-1',
      NOTION_API_TOKEN: 'fixture', NOTION_RESOURCE_DATA_SOURCE_ID: 'resources', NOTION_EDIT_LOG_DATA_SOURCE_ID: 'log',
      NOTION_VERSION: '2026-03-11', PUBLIC_SITE_BASE_URL: 'https://example.com', ROLE_CONFIG_JSON: '{}',
    };
    const path = env.APP_ORIGIN + '/api/resources';
    const headers = { 'Cf-Access-Jwt-Assertion': token, 'X-Local-Test-Email': 'admin@example.com' };
    const list = () => app.fetch(new Request(path, { headers }), env);
    expect((await app.fetch(new Request(path, { headers: { 'X-Local-Test-Email': 'admin@example.com' } }), env)).status).toBe(401);
    for (const role of ['editor', 'approver', 'admin']) {
      env.ROLE_CONFIG_JSON = JSON.stringify({ admin: ['admin@example.com'], ...(role === 'editor' ? {} : { [role]: ['volunteer@example.com'] }) });
      expect(await (await list()).json()).toMatchObject({ actor: { email: 'volunteer@example.com', role } });
    }
  });

  it('accepts a correctly signed token and normalises the email', async () => {
    const { token, jwks } = await fixture();
    await expect(verifyAccessJwt(token, { teamDomain: 'team.cloudflareaccess.com', audience: 'aud-1', jwks })).resolves.toMatchObject({ email: 'editor@example.com' });
  });

  it.each([
    ['issuer', { iss: 'https://other.cloudflareaccess.com' }],
    ['audience', { aud: ['wrong'] }],
    ['expiry', { exp: 1 }],
    ['email', { email: '' }],
  ])('rejects an invalid %s claim', async (_name, overrides) => {
    const { token, jwks } = await fixture(overrides);
    await expect(verifyAccessJwt(token, { teamDomain: 'team.cloudflareaccess.com', audience: 'aud-1', jwks })).rejects.toThrow();
  });

  it('allows documented clock skew but rejects tokens whose nbf is farther in the future', async () => {
    const now = 2_000_000_000;
    const withinSkew = await fixture({ nbf: now + 30, exp: now + 300 });
    await expect(verifyAccessJwt(withinSkew.token, { teamDomain: 'team.cloudflareaccess.com', audience: 'aud-1', jwks: withinSkew.jwks, now })).resolves.toBeDefined();
    const tooEarly = await fixture({ nbf: now + 61, exp: now + 300 });
    await expect(verifyAccessJwt(tooEarly.token, { teamDomain: 'team.cloudflareaccess.com', audience: 'aud-1', jwks: tooEarly.jwks, now })).rejects.toThrow('not active');
  });

  it('rejects a signature made by a different key', async () => {
    const first = await fixture();
    const other = await crypto.subtle.generateKey({ name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' }, true, ['sign', 'verify']);
    const forged = await fixture({}, other.privateKey);
    await expect(verifyAccessJwt(forged.token, { teamDomain: 'team.cloudflareaccess.com', audience: 'aud-1', jwks: first.jwks })).rejects.toThrow('signature');
  });
});

describe('role configuration', () => {
  it('matches exact lowercased emails and rejects unknown users', () => {
    const config = JSON.stringify({ editor: ['EDITOR@example.com'], approver: ['reviewer@example.com'], admin: ['admin@example.com'] });
    expect(resolveRole('editor@example.com', config)).toBe('editor');
    expect(resolveRole('EDITOR@example.com', config)).toBe('editor');
    expect(resolveRole('editor@example.com', JSON.stringify({editor:[' Editor@example.com ']}))).toBe('editor');
    expect(resolveRole('editor+other@example.com', config)).toBeNull();
  });
});
