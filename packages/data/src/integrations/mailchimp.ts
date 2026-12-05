import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto';
import { z } from 'zod';

export const mailchimpCallbackPath = '/api/integrations/mailchimp/oauth/callback';
const oauth = 'https://login.mailchimp.com/oauth2';
const secret = z.string().min(1).max(4096).regex(/^[\x21-\x7e]+$/);
const region = z.string().regex(/^[a-z]{2}[0-9]{1,4}$/);
const credentialSchema = z.discriminatedUnion('method', [
  z.object({ method: z.literal('oauth'), token: secret }),
  z.object({ method: z.literal('api-key'), token: secret, region }),
]);
const attemptSchema = z.object({
  workspaceId: z.uuid(), sessionId: secret, revision: z.uuid().nullable(),
  state: z.string().regex(/^[a-f0-9]{64}$/), expires: z.number(),
});
export type MailchimpCredential = z.infer<typeof credentialSchema>;
export type MailchimpAttempt = z.infer<typeof attemptSchema>;
export type MailchimpConfig = { origin: string; clientId: string; clientSecret: string; key: Buffer };

export function mailchimpConfig(env: NodeJS.ProcessEnv): MailchimpConfig | null {
  if (env.MAILCHIMP_ENABLED !== 'true') return null;
  const origin = URL.parse(env.BETTER_AUTH_URL ?? '');
  if (!origin || origin.username || origin.password || origin.protocol !== 'https:' &&
    !(env.NODE_ENV !== 'production' && origin.protocol === 'http:' && ['127.0.0.1', 'localhost'].includes(origin.hostname))) return null;
  const encoded = env.MAILCHIMP_ENCRYPTION_KEY ?? '', key = Buffer.from(encoded, 'base64');
  const clientId = env.MAILCHIMP_CLIENT_ID, clientSecret = env.MAILCHIMP_CLIENT_SECRET;
  if (!clientId || !clientSecret || !secret.safeParse(clientId).success || !secret.safeParse(clientSecret).success ||
    key.length !== 32 || key.toString('base64') !== encoded) return null;
  return { origin: origin.origin, clientId, clientSecret, key };
}

function seal(config: MailchimpConfig, purpose: string, value: unknown) {
  const iv = randomBytes(12), cipher = createCipheriv('aes-256-gcm', config.key, iv);
  cipher.setAAD(Buffer.from(JSON.stringify(['salesmora.mailchimp', config.origin, purpose])));
  const encrypted = Buffer.concat([cipher.update(JSON.stringify(value)), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), encrypted]).toString('base64url');
}

function open(config: MailchimpConfig, purpose: string, envelope: string): unknown {
  const encrypted = Buffer.from(envelope, 'base64url');
  const cipher = createDecipheriv('aes-256-gcm', config.key, encrypted.subarray(0, 12));
  cipher.setAAD(Buffer.from(JSON.stringify(['salesmora.mailchimp', config.origin, purpose])));
  cipher.setAuthTag(encrypted.subarray(12, 28));
  return JSON.parse(Buffer.concat([cipher.update(encrypted.subarray(28)), cipher.final()]).toString('utf8'));
}

export function newMailchimpAttempt(config: MailchimpConfig, workspaceId: string, sessionId: string, revision: string | null) {
  const state = randomBytes(32).toString('hex');
  const payload = attemptSchema.parse({ workspaceId, sessionId, revision, state, expires: Date.now() + 600_000 });
  const url = new URL(`${oauth}/authorize`);
  url.search = new URLSearchParams({
    response_type: 'code', client_id: config.clientId, redirect_uri: config.origin + mailchimpCallbackPath, state,
  }).toString();
  return { url: url.href, envelope: seal(config, 'oauth-attempt', payload) };
}

export function openMailchimpAttempt(config: MailchimpConfig, envelope: string, sessionId: string, state: string) {
  try {
    const attempt = attemptSchema.parse(open(config, 'oauth-attempt', envelope));
    if (attempt.expires > Date.now() && attempt.state === state && attempt.sessionId === sessionId) return attempt;
  } catch { /* Invalid or expired authorization. */ }
  return undefined;
}

export function sealMailchimpCredential(config: MailchimpConfig, workspaceId: string, credential: MailchimpCredential) {
  return seal(config, `workspace:${workspaceId}`, credentialSchema.parse(credential));
}

export function openMailchimpCredential(config: MailchimpConfig, workspaceId: string, envelope: string) {
  return credentialSchema.parse(open(config, `workspace:${workspaceId}`, envelope));
}

export function mailchimpApiKeyCredential(apiKey: string): MailchimpCredential {
  return credentialSchema.parse({ method: 'api-key', token: apiKey, region: apiKey.split('-').at(-1) });
}

export class MailchimpProviderError extends Error {
  constructor(readonly status: number, readonly retryAfter: string | null = null) {
    super('Mailchimp could not complete the request.');
  }
}

async function requestJson(request: typeof fetch, endpoint: string, options: RequestInit) {
  const init: RequestInit & { cache: 'no-store' } = {
    ...options, redirect: 'error', cache: 'no-store', signal: AbortSignal.timeout(7000),
  };
  const result = await request(endpoint, init);
  if (!result.ok) throw new MailchimpProviderError(result.status, result.headers.get('retry-after'));
  return result.json() as Promise<unknown>;
}

export async function exchangeMailchimpCode(config: MailchimpConfig, code: string, request: typeof fetch = fetch): Promise<MailchimpCredential> {
  const { access_token: token } = z.object({ access_token: secret }).parse(await requestJson(request, `${oauth}/token`, {
    method: 'POST',
    body: new URLSearchParams({
      grant_type: 'authorization_code', client_id: config.clientId, client_secret: config.clientSecret,
      redirect_uri: config.origin + mailchimpCallbackPath, code: secret.parse(code),
    }),
  }));
  return { method: 'oauth', token };
}

function mailchimpRequest(credential: MailchimpCredential, path: string, request: typeof fetch, body?: object) {
  const host = credential.method === 'api-key' ? `${region.parse(credential.region)}.api.mailchimp.com` : 'api.mailchimp.com';
  const headers = { Authorization: `Bearer ${secret.parse(credential.token)}` };
  return requestJson(request, `https://${host}/3.0/${path}`, body
    ? { method: 'POST', headers: { ...headers, 'Content-Type': 'application/json' }, body: JSON.stringify(body) }
    : { headers });
}

export async function readMailchimpAccount(credential: MailchimpCredential, request: typeof fetch = fetch) {
  const value = z.object({ account_id: z.string().min(1).max(200), account_name: z.string().trim().min(1).max(250) })
    .parse(await mailchimpRequest(credential, '?fields=account_id,account_name', request));
  return { id: value.account_id, name: value.account_name };
}

const audience = z.object({ id: z.string().regex(/^[a-zA-Z0-9_-]{1,128}$/), name: z.string().trim().min(1).max(250) });
export async function listMailchimpAudiences(credential: MailchimpCredential, request: typeof fetch = fetch) {
  const pageSchema = z.object({ lists: z.array(audience).max(1000), total_items: z.number().int().nonnegative() });
  const audiences = new Map<string, string>();
  const count = 250;
  let offset = 0;
  for (let pageIndex = 0; pageIndex < 40; pageIndex++) {
    const page = pageSchema.parse(await mailchimpRequest(credential, `lists?fields=lists.id,lists.name,total_items&count=${count}&offset=${offset}`, request));
    for (const item of page.lists) audiences.set(item.id, item.name);
    offset += page.lists.length;
    if (!page.lists.length || offset >= page.total_items) {
      return Array.from(audiences, ([id, label]) => ({ id, label }));
    }
  }
  throw new MailchimpProviderError(422);
}

export async function readMailchimpAudience(credential: MailchimpCredential, id: string, request: typeof fetch = fetch) {
  const result = audience.parse(await mailchimpRequest(credential, `lists/${encodeURIComponent(id)}?fields=id,name`, request));
  if (result.id !== id) throw new MailchimpProviderError(404);
  return result.name;
}

const mergeFields = z.object({
  merge_fields: z.array(z.object({ tag: z.string().min(1), name: z.string(), type: z.string() })),
});

async function mailchimpNameFields(credential: MailchimpCredential, list: string, name: string, request: typeof fetch) {
  const [firstName, ...lastName] = name.trim().split(/\s+/u);
  if (!firstName) return {};
  const { merge_fields } = mergeFields.parse(await mailchimpRequest(credential,
    `${list}/merge-fields?count=1000&fields=merge_fields.tag,merge_fields.name,merge_fields.type`, request));
  const textFields = merge_fields.filter(field => field.type === 'text');
  const findTag = (tag: string, label: string) =>
    (textFields.find(field => field.tag === tag) ?? textFields.find(field => field.name.trim().toLowerCase() === label))?.tag;
  const firstTag = findTag('FNAME', 'first name');
  const lastTag = findTag('LNAME', 'last name');
  return {
    ...(firstTag && { [firstTag]: firstName }),
    ...(lastTag && lastTag !== firstTag && lastName.length && { [lastTag]: lastName.join(' ') }),
  };
}

/** Leave all existing Mailchimp contacts and their subscription states untouched. */
export async function enrollNewMailchimpContact(credential: MailchimpCredential, audienceId: string,
  { email, name }: { email: string; name: string }, request: typeof fetch = fetch) {
  const list = `lists/${encodeURIComponent(audienceId)}`;
  const members = `${list}/members`;
  const hash = createHash('md5').update(email).digest('hex'); // Mailchimp's member lookup identifier.
  try {
    await mailchimpRequest(credential, `${members}/${hash}?fields=id`, request);
    return;
  } catch (error) {
    if (!(error instanceof MailchimpProviderError) || error.status !== 404) throw error;
  }
  const [rawSettings, nameFields] = await Promise.all([
    mailchimpRequest(credential, `${list}?fields=id,double_optin`, request),
    mailchimpNameFields(credential, list, name, request),
  ]);
  const settings = z.object({ id: z.literal(audienceId), double_optin: z.boolean() }).parse(rawSettings);
  await mailchimpRequest(credential, members, request, {
    email_address: email,
    status: settings.double_optin ? 'pending' : 'subscribed',
    ...(Object.keys(nameFields).length && { merge_fields: nameFields }),
  });
}
