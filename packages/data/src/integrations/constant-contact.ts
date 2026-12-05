import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import { z } from 'zod';

const oauth = 'https://authz.constantcontact.com/oauth2/default/v1';
const api = 'https://api.cc.email';
const listPath = '/v3/contact_lists';
const scopes = ['contact_data', 'offline_access'];
export const constantContactCallbackPath = '/api/integrations/constant-contact/oauth/callback';

const secret = z.string().min(1).max(4096).regex(/^[\x21-\x7e]+$/);
const stateSchema = z.string().regex(/^[a-f0-9]{64}$/);
const attemptSchema = z.object({
  workspaceId: z.uuid(), sessionId: secret, revision: z.uuid().nullable(), state: stateSchema, expiresAt: z.number(),
});
const credentialSchema = z.object({ accessToken: secret, refreshToken: secret, expiresAt: z.number().int().positive() });
export type ConstantContactAttempt = z.infer<typeof attemptSchema>;
export type ConstantContactCredential = z.infer<typeof credentialSchema>;
export type ConstantContactConfig = { origin: string; clientId: string; clientSecret: string; key: Buffer };

export function constantContactConfig(env: NodeJS.ProcessEnv): ConstantContactConfig | null {
  if (env.CONSTANT_CONTACT_ENABLED !== 'true') return null;
  const origin = URL.parse(env.BETTER_AUTH_URL ?? '');
  const local = origin?.protocol === 'http:' && ['localhost', '127.0.0.1'].includes(origin.hostname) && env.NODE_ENV !== 'production';
  const clientId = env.CONSTANT_CONTACT_CLIENT_ID ?? '', clientSecret = env.CONSTANT_CONTACT_CLIENT_SECRET ?? '';
  const encoded = env.CONSTANT_CONTACT_ENCRYPTION_KEY ?? '', key = Buffer.from(encoded, 'base64');
  if (!origin || origin.username || origin.password || (origin.protocol !== 'https:' && !local) ||
    !secret.safeParse(clientId).success || clientId.includes(':') || !secret.safeParse(clientSecret).success ||
    key.length !== 32 || key.toString('base64') !== encoded) return null;
  return { origin: origin.origin, clientId, clientSecret, key };
}

function seal(config: ConstantContactConfig, purpose: string, value: unknown) {
  const iv = randomBytes(12), cipher = createCipheriv('aes-256-gcm', config.key, iv);
  cipher.setAAD(Buffer.from(JSON.stringify(['salesmora.constant-contact', config.origin, purpose])));
  const encrypted = Buffer.concat([cipher.update(JSON.stringify(value)), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), encrypted]).toString('base64url');
}

function open(config: ConstantContactConfig, purpose: string, envelope: string): unknown {
  const bytes = Buffer.from(envelope, 'base64url');
  const decipher = createDecipheriv('aes-256-gcm', config.key, bytes.subarray(0, 12));
  decipher.setAAD(Buffer.from(JSON.stringify(['salesmora.constant-contact', config.origin, purpose])));
  decipher.setAuthTag(bytes.subarray(12, 28));
  return JSON.parse(Buffer.concat([decipher.update(bytes.subarray(28)), decipher.final()]).toString('utf8'));
}

export function newConstantContactAttempt(config: ConstantContactConfig, workspaceId: string, sessionId: string, revision: string | null) {
  const state = randomBytes(32).toString('hex');
  const attempt = attemptSchema.parse({ workspaceId, sessionId, revision, state, expiresAt: Date.now() + 600_000 });
  const url = new URL(`${oauth}/authorize`);
  url.search = new URLSearchParams({
    client_id: config.clientId, redirect_uri: config.origin + constantContactCallbackPath,
    response_type: 'code', scope: scopes.join(' '), state,
  }).toString();
  return { url: url.href, envelope: seal(config, 'oauth-attempt', attempt) };
}

export function openConstantContactAttempt(config: ConstantContactConfig, envelope: string, sessionId: string, state: string) {
  try {
    const attempt = attemptSchema.parse(open(config, 'oauth-attempt', envelope));
    if (attempt.expiresAt > Date.now() && attempt.sessionId === sessionId && attempt.state === state) return attempt;
  } catch { /* Invalid authorization attempt. */ }
  return undefined;
}

export function sealConstantContactCredential(config: ConstantContactConfig, workspaceId: string, credential: ConstantContactCredential) {
  return seal(config, `workspace:${workspaceId}`, credentialSchema.parse(credential));
}

export function openConstantContactCredential(config: ConstantContactConfig, workspaceId: string, envelope: string) {
  return credentialSchema.parse(open(config, `workspace:${workspaceId}`, envelope));
}

export class ConstantContactProviderError extends Error {
  constructor(readonly status: number) { super('Constant Contact could not complete the request.'); }
}

function requestOptions(options: RequestInit): RequestInit & { cache: 'no-store' } {
  return { ...options, redirect: 'error', cache: 'no-store', signal: AbortSignal.timeout(7000) };
}

async function tokenRequest(config: ConstantContactConfig, fields: Record<string, string>, request: typeof fetch) {
  const response = await request(`${oauth}/token`, requestOptions({
    method: 'POST', body: new URLSearchParams(fields),
    headers: { Authorization: `Basic ${Buffer.from(`${config.clientId}:${config.clientSecret}`).toString('base64')}`,
      Accept: 'application/json', 'Content-Type': 'application/x-www-form-urlencoded' },
  }));
  if (!response.ok) {
    const error = response.status === 400 ? await response.json().catch(() => null) as { error?: unknown } | null : null;
    throw new ConstantContactProviderError(error?.error === 'invalid_grant' ? 401 : response.status);
  }
  const body = z.object({
    token_type: z.string().refine(type => type.toLowerCase() === 'bearer'),
    access_token: secret, refresh_token: secret, scope: z.string().optional(),
    expires_in: z.union([z.number(), z.string().regex(/^\d+$/).transform(Number)]).pipe(z.number().int().positive().max(86_400)),
  }).parse(await response.json());
  if ((fields.grant_type === 'authorization_code' || body.scope !== undefined) &&
    !scopes.every(scope => body.scope?.split(/\s+/).includes(scope))) throw new ConstantContactProviderError(403);
  return { accessToken: body.access_token, refreshToken: body.refresh_token, expiresAt: Date.now() + body.expires_in * 1000 };
}

export function exchangeConstantContactCode(config: ConstantContactConfig, code: string, request: typeof fetch = fetch) {
  return tokenRequest(config, { grant_type: 'authorization_code', code: secret.parse(code), redirect_uri: config.origin + constantContactCallbackPath }, request);
}

export function refreshConstantContactToken(config: ConstantContactConfig, refreshToken: string, request: typeof fetch = fetch) {
  return tokenRequest(config, { grant_type: 'refresh_token', refresh_token: secret.parse(refreshToken) }, request);
}

async function read(token: string, url: URL, request: typeof fetch) {
  const response = await request(url.href, requestOptions({
    headers: { Authorization: `Bearer ${secret.parse(token)}`, Accept: 'application/json' },
  }));
  if (!response.ok) throw new ConstantContactProviderError(response.status);
  return response.json() as Promise<unknown>;
}

const listSchema = z.object({ list_id: z.uuid(), name: z.string().trim().min(1).max(255) });
const listPage = z.object({ lists: z.array(listSchema).max(1000), _links: z.object({ next: z.object({ href: z.string().max(4096) }).optional() }).optional() });

export async function listConstantContactDestinations(token: string, request: typeof fetch = fetch) {
  const destinations = new Map<string, string>();
  const visited = new Set<string>();
  let url: URL | null = new URL(`${listPath}?status=active&channel_type=email&limit=1000`, api);
  while (url) {
    if (url.origin !== api || url.username || url.password || url.pathname !== listPath || url.hash ||
      visited.has(url.href) || visited.size >= 20) throw new ConstantContactProviderError(422);
    visited.add(url.href);
    const page = listPage.parse(await read(token, url, request));
    for (const list of page.lists) destinations.set(list.list_id, list.name);
    const next: string | undefined = page._links?.next?.href;
    url = next ? new URL(next, url) : null;
  }
  return Array.from(destinations, ([id, label]) => ({ id, label }));
}

export async function readConstantContactList(token: string, id: string, request: typeof fetch = fetch) {
  const list = listSchema.parse(await read(token, new URL(`${listPath}/${z.uuid().parse(id)}`, api), request));
  if (list.list_id !== id) throw new ConstantContactProviderError(404);
  return list.name;
}

const contactPath = '/v3/contacts';
const contactsPage = z.object({ contacts: z.array(z.unknown()), _links: z.object({ next: z.unknown().optional() }).optional() });

export async function enrollNewConstantContact(token: string, listId: string, contact: { email: string; name: string },
  request: typeof fetch = fetch): Promise<'created' | 'skipped'> {
  if (contact.email.length > 80) return 'skipped';
  const lookup = new URL(contactPath, api);
  lookup.search = new URLSearchParams({ email: contact.email, status: 'all' }).toString();
  const existing = contactsPage.parse(await read(token, lookup, request));
  // The pilot leaves every existing address alone, including deleted contacts and list removals.
  if (existing.contacts.length || existing._links?.next) return 'skipped';

  const [first, ...last] = contact.name.trim().split(/\s+/);
  const nameField = (value: string) => Array.from(value).slice(0, 50).join('') || undefined;
  const response = await request(new URL(contactPath, api).href, requestOptions({
    method: 'POST',
    headers: { Authorization: `Bearer ${secret.parse(token)}`, Accept: 'application/json', 'Content-Type': 'application/json' },
    body: JSON.stringify({
      email_address: { address: contact.email, permission_to_send: 'explicit' },
      create_source: 'Contact',
      first_name: nameField(first),
      last_name: nameField(last.join(' ')),
      list_memberships: [z.uuid().parse(listId)],
    }),
  }));
  // Another writer may have created the address between lookup and creation.
  if (response.status === 409) return 'skipped';
  if (response.status !== 201) throw new ConstantContactProviderError(response.status);
  return 'created';
}
