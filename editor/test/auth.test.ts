import { describe, expect, it } from 'vitest';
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
