export type Role = 'editor' | 'approver' | 'admin';

export interface AccessIdentity {
  email: string;
  claims: Record<string, unknown>;
}

type AccessJwk = JsonWebKey & { kid?: string };

interface VerifyOptions {
  teamDomain: string;
  audience: string;
  jwks: { keys: AccessJwk[] };
  now?: number;
}

const decoder = new TextDecoder();
const encoder = new TextEncoder();

function decodeBase64Url(value: string): Uint8Array {
  const base64 = value.replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(value.length / 4) * 4, '=');
  const binary = atob(base64);
  return Uint8Array.from(binary, (character) => character.charCodeAt(0));
}

function parsePart(value: string): Record<string, unknown> {
  return JSON.parse(decoder.decode(decodeBase64Url(value))) as Record<string, unknown>;
}

export async function verifyAccessJwt(token: string, options: VerifyOptions): Promise<AccessIdentity> {
  const parts = token.split('.');
  if (parts.length !== 3) throw new Error('invalid access token');
  const [encodedHeader, encodedPayload, encodedSignature] = parts;
  const header = parsePart(encodedHeader);
  const claims = parsePart(encodedPayload);
  if (header.alg !== 'RS256' || typeof header.kid !== 'string') throw new Error('unsupported access token');
  const keyData = options.jwks.keys.find((key) => key.kid === header.kid);
  if (!keyData) throw new Error('access signing key not found');
  const key = await crypto.subtle.importKey('jwk', keyData, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['verify']);
  const validSignature = await crypto.subtle.verify(
    'RSASSA-PKCS1-v1_5',
    key,
    new Uint8Array(decodeBase64Url(encodedSignature)),
    encoder.encode(`${encodedHeader}.${encodedPayload}`),
  );
  if (!validSignature) throw new Error('invalid access token signature');

  const expectedIssuer = `https://${options.teamDomain}`;
  if (claims.iss !== expectedIssuer) throw new Error('invalid access token issuer');
  const audiences = Array.isArray(claims.aud) ? claims.aud : [claims.aud];
  if (!audiences.includes(options.audience)) throw new Error('invalid access token audience');
  const now = options.now ?? Math.floor(Date.now() / 1000);
  const clockSkewSeconds = 60;
  if (typeof claims.exp !== 'number' || claims.exp <= now - clockSkewSeconds) throw new Error('access token expired');
  if (claims.nbf !== undefined && (typeof claims.nbf !== 'number' || claims.nbf > now + clockSkewSeconds)) throw new Error('access token not active');
  if (typeof claims.email !== 'string' || !claims.email.trim()) throw new Error('access token email missing');
  return { email: claims.email.trim().toLowerCase(), claims };
}

export function resolveRole(email: string, rawConfig: string): Role | null {
  let config: unknown;
  try {
    config = JSON.parse(rawConfig);
  } catch {
    throw new Error('invalid role configuration');
  }
  if (!config || typeof config !== 'object') throw new Error('invalid role configuration');
  const lowered = email.trim().toLowerCase();
  for (const role of ['admin', 'approver', 'editor'] as const) {
    const values = (config as Record<string, unknown>)[role];
    if (!Array.isArray(values)) continue;
    if (values.some((value) => typeof value === 'string' && lowered !== '' && value.trim().toLowerCase() === lowered)) return role;
  }
  return null;
}

export async function fetchTeamJwks(teamDomain: string, fetcher: typeof fetch = fetch): Promise<{ keys: AccessJwk[] }> {
  const response = await fetcher(`https://${teamDomain}/cdn-cgi/access/certs`);
  if (!response.ok) throw new Error('unable to load access signing keys');
  return response.json() as Promise<{ keys: AccessJwk[] }>;
}
