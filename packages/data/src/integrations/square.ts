import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import { squareProductionPaymentUrl, squareResourceId, squareSandboxPaymentUrl } from '@salesmora/contracts';
import { z } from 'zod';

const hosts = { sandbox: 'https://connect.squareupsandbox.com', production: 'https://connect.squareup.com' } as const;
const apiVersion = '2026-11-18';
const setupScope = 'MERCHANT_PROFILE_READ';
const checkoutScopes = [setupScope, 'CUSTOMERS_WRITE', 'ORDERS_WRITE', 'INVOICES_WRITE', 'INVOICES_READ'];
export const squareEstimateDepositEnabled = (env: NodeJS.ProcessEnv) =>
  env.SQUARE_ESTIMATE_DEPOSIT_ENABLED === 'true' && squareCheckoutEnabled(env);
export function squareCheckoutEnabled(env: NodeJS.ProcessEnv) {
  const workspace = env.SQUARE_CHECKOUT_TEST_WORKSPACE_ID;
  const hasValidWorkspace = !workspace || z.uuid().safeParse(workspace).success;
  return env.SQUARE_CHECKOUT_ENABLED === 'true' && hasValidWorkspace && !!squareConfig(env);
}

export function squareCheckoutAllowedForWorkspace(env: NodeJS.ProcessEnv, workspaceId: string) {
  return squareCheckoutEnabled(env) && (!env.SQUARE_CHECKOUT_TEST_WORKSPACE_ID || env.SQUARE_CHECKOUT_TEST_WORKSPACE_ID === workspaceId);
}
export const squareCallbackPath = '/api/integrations/square/oauth/callback';

const secret = z.string().min(1).max(1024).regex(/^[\x21-\x7e]+$/);
const label = z.string().trim().min(1).max(255);
const stateSchema = z.string().regex(/^[a-f0-9]{64}$/);
const attemptSchema = z.object({
  workspaceId: z.uuid(), sessionId: secret, revision: z.uuid().nullable(), state: stateSchema, expiresAt: z.number(), checkout: z.boolean(),
});
const credentialSchema = z.object({
  accessToken: secret, refreshToken: secret, expiresAt: z.number().int().positive(), merchantId: squareResourceId,
});
export type SquareConfig = { environment: keyof typeof hosts; origin: string; applicationId: string; applicationSecret: string; key: Buffer };
export type SquareAttempt = z.infer<typeof attemptSchema>;
export type SquareCredential = z.infer<typeof credentialSchema>;

export function squareConfig(env: NodeJS.ProcessEnv): SquareConfig | null {
  if (env.SQUARE_ENABLED !== 'true') return null;
  const origin = URL.parse(env.BETTER_AUTH_URL ?? '');
  const development = env.NODE_ENV !== 'production' && origin?.protocol === 'http:' &&
    ['localhost', '127.0.0.1'].includes(origin.hostname);
  const environment = env.SQUARE_ENVIRONMENT ?? 'sandbox';
  if (environment !== 'sandbox' && environment !== 'production') return null;
  const applicationId = (environment === 'sandbox' ? env.SQUARE_SANDBOX_APPLICATION_ID : env.SQUARE_PRODUCTION_APPLICATION_ID) ?? '';
  const applicationSecret = (environment === 'sandbox' ? env.SQUARE_SANDBOX_APPLICATION_SECRET : env.SQUARE_PRODUCTION_APPLICATION_SECRET) ?? '';
  const encoded = env.SQUARE_ENCRYPTION_KEY ?? '';
  const key = Buffer.from(encoded, 'base64');
  if (!origin || origin.username || origin.password || (origin.protocol !== 'https:' && !development) ||
    !(environment === 'sandbox' ? /^sandbox-sq0idb-[A-Za-z0-9_-]+$/ : /^sq0idp-[A-Za-z0-9_-]+$/).test(applicationId) || applicationId.length > 191 ||
    !secret.safeParse(applicationSecret).success || key.length !== 32 || key.toString('base64') !== encoded) return null;
  return { environment, origin: origin.origin, applicationId, applicationSecret, key };
}

function context(config: SquareConfig, purpose: string) {
  return Buffer.from(JSON.stringify(['salesmora.square', hosts[config.environment], config.origin, config.applicationId, purpose]));
}

function seal(config: SquareConfig, purpose: string, value: unknown) {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', config.key, iv);
  cipher.setAAD(context(config, purpose));
  const ciphertext = Buffer.concat([cipher.update(JSON.stringify(value)), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), ciphertext]).toString('base64url');
}

function open(config: SquareConfig, purpose: string, envelope: string): unknown {
  const bytes = Buffer.from(envelope, 'base64url');
  const decipher = createDecipheriv('aes-256-gcm', config.key, bytes.subarray(0, 12));
  decipher.setAAD(context(config, purpose));
  decipher.setAuthTag(bytes.subarray(12, 28));
  return JSON.parse(Buffer.concat([decipher.update(bytes.subarray(28)), decipher.final()]).toString('utf8'));
}

export function newSquareAttempt(config: SquareConfig, workspaceId: string, sessionId: string, revision: string | null, checkout = false) {
  const state = randomBytes(32).toString('hex');
  const attempt = attemptSchema.parse({ workspaceId, sessionId, revision, state, expiresAt: Date.now() + 600_000, checkout });
  const url = new URL('/oauth2/authorize', hosts[config.environment]);
  url.search = new URLSearchParams({
    client_id: config.applicationId, redirect_uri: config.origin + squareCallbackPath,
    response_type: 'code', scope: checkout ? checkoutScopes.join(' ') : setupScope, state,
  }).toString();
  return { url: url.href, envelope: seal(config, 'oauth-attempt', attempt) };
}

export function openSquareAttempt(config: SquareConfig, envelope: string, sessionId: string, state: string) {
  try {
    const attempt = attemptSchema.parse(open(config, 'oauth-attempt', envelope));
    if (attempt.expiresAt > Date.now() && attempt.sessionId === sessionId && attempt.state === state) return attempt;
  } catch { /* Invalid authorization attempt. */ }
  return undefined;
}

export function sealSquareCredential(config: SquareConfig, workspaceId: string, credential: SquareCredential) {
  return seal(config, `workspace:${workspaceId}`, credentialSchema.parse(credential));
}

export function openSquareCredential(config: SquareConfig, workspaceId: string, envelope: string) {
  return credentialSchema.parse(open(config, `workspace:${workspaceId}`, envelope));
}

export class SquareProviderError extends Error {
  constructor(readonly status: number) { super('Square could not complete the request.'); }
}

async function squareRequest(config: SquareConfig, path: string, options: RequestInit, request: typeof fetch) {
  const init: RequestInit & { cache: 'no-store' } = {
    ...options, redirect: 'error', cache: 'no-store', signal: AbortSignal.timeout(7000),
    headers: { Accept: 'application/json', 'Square-Version': apiVersion, ...options.headers },
  };
  const response = await request(new URL(path, hosts[config.environment]).href, init);
  if (!response.ok) {
    if (path === '/oauth2/token' && response.status === 400) {
      const body = await response.json().catch(() => null) as { errors?: { code?: string }[]; error?: string } | null;
      if (body?.error === 'invalid_grant' || (Array.isArray(body?.errors) &&
        body.errors.some(error => error?.code === 'INVALID_GRANT' || error?.code === 'AUTHORIZATION_ERROR'))) {
        throw new SquareProviderError(401);
      }
    }
    throw new SquareProviderError(response.status);
  }
  return response.json() as Promise<unknown>;
}

async function tokenRequest(config: SquareConfig, fields: Record<string, string>, request: typeof fetch) {
  const result = z.object({
    access_token: secret, refresh_token: secret, merchant_id: squareResourceId, expires_at: z.iso.datetime({ offset: true }),
    token_type: z.string().refine(value => value.toLowerCase() === 'bearer'),
  }).parse(await squareRequest(config, '/oauth2/token', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ client_id: config.applicationId, client_secret: config.applicationSecret, ...fields }),
  }, request));
  const expiresAt = Date.parse(result.expires_at);
  if (expiresAt <= Date.now()) throw new SquareProviderError(401);
  return {
    accessToken: result.access_token, refreshToken: result.refresh_token, merchantId: result.merchant_id, expiresAt,
  };
}

export function exchangeSquareCode(config: SquareConfig, code: string, request: typeof fetch = fetch) {
  return tokenRequest(config, {
    grant_type: 'authorization_code', code: secret.max(191).parse(code), redirect_uri: config.origin + squareCallbackPath,
  }, request);
}

export function refreshSquareToken(config: SquareConfig, refreshToken: string, request: typeof fetch = fetch) {
  return tokenRequest(config, { grant_type: 'refresh_token', refresh_token: secret.parse(refreshToken) }, request);
}

function read(config: SquareConfig, path: string, token: string, request: typeof fetch) {
  return squareRequest(config, path, { headers: { Authorization: `Bearer ${secret.parse(token)}` } }, request);
}

const locationSchema = z.object({
  id: squareResourceId, name: label.optional(), merchant_id: squareResourceId,
  status: z.string(), currency: z.string().optional(), capabilities: z.array(z.string()).default([]),
});

function eligible(location: z.infer<typeof locationSchema>, merchantId: string) {
  return location.merchant_id === merchantId && location.status === 'ACTIVE' && location.currency === 'USD' &&
    location.capabilities.includes('CREDIT_CARD_PROCESSING');
}

export async function readSquareMerchant(config: SquareConfig, credential: SquareCredential, request: typeof fetch = fetch) {
  const { merchant } = z.object({
    merchant: z.object({ id: squareResourceId, business_name: label.optional(), status: z.string() }),
  }).parse(await read(config, '/v2/merchants/me', credential.accessToken, request));
  if (merchant.id !== credential.merchantId || merchant.status !== 'ACTIVE') throw new SquareProviderError(403);
  return merchant.business_name ?? 'Square merchant';
}

export async function listSquareLocations(config: SquareConfig, credential: SquareCredential, request: typeof fetch = fetch) {
  const { locations } = z.object({ locations: z.array(locationSchema).max(1000).default([]) })
    .parse(await read(config, '/v2/locations', credential.accessToken, request));
  return locations.filter(location => eligible(location, credential.merchantId))
    .map(location => ({ id: location.id, label: location.name ?? 'Unnamed location' }));
}

export async function readSquareLocation(config: SquareConfig, credential: SquareCredential, id: string, request: typeof fetch = fetch) {
  const path = '/v2/locations/' + squareResourceId.parse(id);
  const { location } = z.object({ location: locationSchema }).parse(await read(config, path, credential.accessToken, request));
  if (location.id !== id || !eligible(location, credential.merchantId)) throw new SquareProviderError(422);
  return location.name ?? 'Unnamed location';
}

export async function verifySquareCheckoutScopes(config: SquareConfig, credential: SquareCredential, request: typeof fetch = fetch) {
  const result = z.object({ merchant_id: squareResourceId, client_id: secret, scopes: z.array(z.string()) })
    .parse(await squareRequest(config, '/oauth2/token/status', {
      method: 'POST', headers: { Authorization: `Bearer ${credential.accessToken}` },
    }, request));
  if (result.client_id !== config.applicationId || result.merchant_id !== credential.merchantId ||
    !checkoutScopes.every(scope => result.scopes.includes(scope))) throw new SquareProviderError(403);
}

function write(config: SquareConfig, path: string, credential: SquareCredential, body: object, request: typeof fetch) {
  return squareRequest(config, path, {
    method: 'POST',
    headers: { Authorization: `Bearer ${credential.accessToken}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  }, request);
}

export async function createSquareInvoiceRecipient(config: SquareConfig, credential: SquareCredential, idempotencyKey: string,
  recipient: { name: string; email: string }, request: typeof fetch = fetch) {
  const result = z.object({ customer: z.object({ id: squareResourceId }) })
    .parse(await write(config, '/v2/customers', credential, {
      idempotency_key: idempotencyKey, given_name: recipient.name, email_address: recipient.email,
    }, request));
  return result.customer.id;
}

const usdMoney = z.object({ amount: z.number().int().nonnegative(), currency: z.literal('USD') });

export async function createSquareInvoiceOrder(config: SquareConfig, credential: SquareCredential, idempotencyKey: string,
  order: { locationId: string; customerId: string; number: string; amount: number; title?: string }, request: typeof fetch = fetch) {
  const result = z.object({
    order: z.object({ id: squareResourceId, location_id: squareResourceId, total_money: usdMoney }),
  }).parse(await write(config, '/v2/orders', credential, {
    idempotency_key: idempotencyKey,
    order: { location_id: order.locationId, customer_id: order.customerId, state: 'OPEN',
      line_items: [{ name: order.title ?? `Invoice ${order.number}`, quantity: '1', base_price_money: { amount: order.amount, currency: 'USD' } }] },
  }, request));
  if (result.order.location_id !== order.locationId || result.order.total_money.amount !== order.amount) throw new SquareProviderError(422);
  return result.order.id;
}

const squareInvoiceId = z.string().regex(/^[A-Za-z0-9_:-]{1,192}$/);
const squareInvoiceResponse = z.object({ invoice: z.object({
  id: squareInvoiceId, location_id: squareResourceId, order_id: squareResourceId, version: z.number().int().nonnegative(),
  status: z.string(), public_url: z.string().optional(),
  payment_requests: z.array(z.object({ computed_amount_money: usdMoney.optional() })).optional(),
}), errors: z.array(z.unknown()).optional() });

function checkedSquareInvoice(value: unknown) {
  const result = squareInvoiceResponse.parse(value);
  if (result.errors?.length) throw new SquareProviderError(422);
  return result.invoice;
}

export async function createSquareInvoiceDraft(config: SquareConfig, credential: SquareCredential, idempotencyKey: string,
  invoice: { locationId: string; customerId: string; orderId: string; number: string; dueDate: string; title?: string }, request: typeof fetch = fetch) {
  const draft = checkedSquareInvoice(await write(config, '/v2/invoices', credential, {
    idempotency_key: idempotencyKey,
    invoice: {
      location_id: invoice.locationId, order_id: invoice.orderId, title: invoice.title ?? `Invoice ${invoice.number}`,
      primary_recipient: { customer_id: invoice.customerId }, delivery_method: 'SHARE_MANUALLY',
      accepted_payment_methods: { card: true },
      payment_requests: [{ request_type: 'BALANCE', automatic_payment_source: 'NONE', tipping_enabled: false, due_date: invoice.dueDate }],
    },
  }, request));
  if (draft.order_id !== invoice.orderId || draft.location_id !== invoice.locationId || draft.status !== 'DRAFT') throw new SquareProviderError(422);
  return { id: draft.id, version: draft.version };
}

export async function publishSquareInvoice(config: SquareConfig, credential: SquareCredential, idempotencyKey: string,
  invoice: { id: string; version: number; orderId: string; locationId: string; amount: number }, request: typeof fetch = fetch) {
  const path = '/v2/invoices/' + encodeURIComponent(squareInvoiceId.parse(invoice.id));
  const payload = await write(config, path + '/publish', credential, { version: invoice.version, idempotency_key: idempotencyKey }, request);
  const initial = checkedSquareInvoice(payload);
  const published = initial.public_url ? initial : checkedSquareInvoice(await read(config, path, credential.accessToken, request));
  const amount = published.payment_requests?.[0]?.computed_amount_money?.amount;
  if (published.id !== invoice.id || published.order_id !== invoice.orderId || published.location_id !== invoice.locationId ||
    published.status !== 'UNPAID' || published.payment_requests?.length !== 1 || amount !== invoice.amount) throw new SquareProviderError(422);
  return (config.environment === 'sandbox' ? squareSandboxPaymentUrl : squareProductionPaymentUrl).parse(published.public_url);
}
