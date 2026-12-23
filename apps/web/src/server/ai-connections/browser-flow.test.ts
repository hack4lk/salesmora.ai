import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { completeFlow, continueFlow, flowCookie, readFlow, type AIProvider } from './browser-flow';
import { authorize, decision, resume } from './browser-handlers';
import { gated, mcpProvider, metadata, jwks, resourceMetadata, register, token } from './runtime';

const mocks = vi.hoisted(() => ({ session: vi.fn(), cookie: vi.fn(), provider: vi.fn(), consent: vi.fn() }));
vi.mock('server-only', () => ({}));
vi.mock('next/headers', () => ({ cookies: async () => ({ get: mocks.cookie }) }));
vi.mock('../auth/auth', () => ({ authPool: {} }));
vi.mock('../auth/session', () => ({ getSession: mocks.session }));
vi.mock('../workspaces/store', () => ({ database: () => ({}) }));
vi.mock('../authorization/permissions', () => ({ enabledPermissions: [] }));
vi.mock('./provider', () => ({ createAIProvider: mocks.provider }));

const origin = 'https://example.test';
const resource = origin + '/api/mcp';
const redirect = 'https://claude.ai/api/mcp/auth_callback';
const query = new URLSearchParams({
  client_id: 'fixture',
  state: 'nonce',
  resource,
  redirect_uri: redirect,
  response_type: 'code',
  code_challenge_method: 'S256',
  code_challenge: 'a'.repeat(43),
}).toString();
const provider = {
  resource,
  loginPage: '/ai-connections/login',
  consentPage: '/ai-connections/consent',
  consent: mocks.consent,
} as unknown as AIProvider;
const id = '40000000-0000-4000-8000-000000000001';
const submission = { flow: id, workspaceId: id, decision: { accept: true } };
const post = (data: unknown = submission, source = origin) =>
  new Request(origin + '/ai-connections/decision', {
    method: 'POST',
    headers: { origin: source, 'content-type': 'application/json' },
    body: JSON.stringify(data),
  });
const callback = (base = redirect, state = 'nonce') =>
  Response.json({ url: base + '?' + new URLSearchParams({ state, iss: origin, code: 'fixture' }) });
beforeEach(() => {
  vi.resetAllMocks();
  vi.stubEnv('AI_CONNECTIONS_OAUTH_ENABLED', 'true');
  vi.stubEnv('BETTER_AUTH_URL', origin);
  vi.stubEnv('BETTER_AUTH_SECRET', 'fixture'.repeat(6));
  mocks.provider.mockReturnValue(provider);
  mocks.cookie.mockReturnValue({ value: Buffer.from(query).toString('base64url') });
  mocks.session.mockResolvedValue({ user: { id: 'viewer' }, session: { id: 'current' } });
  mocks.consent.mockImplementation(async () => callback());
});
afterEach(() => vi.unstubAllEnvs());

it('leaves the entire surface closed by default and on insecure origins', async () => {
  for (const flag of [undefined, 'false', 'true']) {
    vi.stubEnv('AI_CONNECTIONS_OAUTH_ENABLED', flag);
    if (flag === 'true') vi.stubEnv('BETTER_AUTH_URL', 'http://localhost');
    for (const handler of [authorize, decision, resume, metadata, jwks, resourceMetadata, register, token]) {
      expect((await handler(post())).status).toBe(404);
    }
  }
  expect(mocks.provider).not.toHaveBeenCalled();
  expect(mocks.session).not.toHaveBeenCalled();
});
it('keeps signed continuations in separate secure cookies and rejects external redirects', async () => {
  const start = () => continueFlow(provider, Response.redirect(origin + provider.loginPage + '?' + query));
  const first = await start(),
    second = await start();
  const location = new URL(first.headers.get('location')!);
  expect(location.searchParams.size).toBe(1);
  expect(first.headers.get('location')).not.toEqual(second.headers.get('location'));
  const key = flowCookie(location.searchParams.get('flow')!);
  const cookie = first.cookies.get(key);
  expect(cookie).toMatchObject({ secure: true, httpOnly: true, sameSite: 'lax', maxAge: 600, path: '/' });
  expect(readFlow(cookie?.value)).toBe(query);
  expect(
    (await continueFlow(provider, Response.redirect('https://other.test/ai-connections/login?' + query)))
      .status,
  ).toBe(400);
});
it('rejects a changed callback or state', async () => {
  for (const result of [callback('https://other.test/'), callback(redirect, 'wrong')]) {
    expect((await completeFlow(provider, id, query, result, true)).status).toBe(400);
  }
});
it('requires a same-origin decision, a continuation and a current session', async () => {
  expect((await decision(post(submission, 'https://other.test'))).status).toBe(400);
  expect((await decision(post({ ...submission, userId: 'other' }))).status).toBe(400);
  mocks.cookie.mockReturnValueOnce(undefined);
  expect((await decision(post())).status).toBe(400);
  mocks.session.mockResolvedValueOnce(null);
  expect((await decision(post())).status).toBe(400);
  expect(mocks.consent).not.toHaveBeenCalled();
});
it('binds the decision to the web session and clears its own cookie', async () => {
  const customerGrants = { 'customers.detail': 'workspace', 'customers.update': 'workspace' };
  const result = await decision(post({ ...submission, customerGrants }));
  expect(result.status).toBe(200);
  expect(mocks.consent).toHaveBeenCalledWith(
    expect.any(Request),
    { workspaceId: id, userId: 'viewer', sessionId: 'current', query },
    submission.decision,
    { customerGrants },
  );
  expect(result.headers.get('set-cookie')).toContain('Max-Age=0');
  expect(result.headers.get('cache-control')).toContain('no-store');
});

it('requires both release switches and HTTPS for the setup URL and Leads endpoint', () => {
  vi.stubEnv('AI_CONNECTIONS_MCP_ENABLED', 'false');
  expect(mcpProvider()).toBeUndefined();
  vi.stubEnv('AI_CONNECTIONS_MCP_ENABLED', 'true');
  expect(mcpProvider()?.resource).toBe(resource);
  vi.stubEnv('BETTER_AUTH_URL', 'http://example.test');
  expect(mcpProvider()).toBeUndefined();
  vi.stubEnv('BETTER_AUTH_URL', origin);
  vi.stubEnv('AI_CONNECTIONS_OAUTH_ENABLED', 'false');
  expect(mcpProvider()).toBeUndefined();
});

it('keeps credential and customer data out of provider failures and logs', async () => {
  const sentinel = 'fixture-refresh-and-customer-555-0123';
  const logs = [
    vi.spyOn(console, 'error'),
    vi.spyOn(console, 'warn'),
    vi.spyOn(console, 'log'),
    vi.spyOn(console, 'info'),
  ];
  try {
    const request = () =>
      new Request(origin + '/api/auth/oauth2/token', {
        method: 'POST',
        headers: { authorization: 'Basic ' + sentinel, cookie: 'session=' + sentinel },
        body: 'refresh_token=' + sentinel,
      });
    for (const response of [
      await gated(async () =>
        Response.json(
          { error: 'invalid_grant', error_description: sentinel },
          { status: 400, headers: { 'set-cookie': sentinel, 'x-error': sentinel } },
        ),
      )(request()),
      await gated(async () => Response.json({ error: sentinel }, { status: 401 }))(request()),
      await gated(async () => {
        throw Error(sentinel);
      })(request()),
    ]) {
      expect(response.ok).toBe(false);
      expect(await response.text()).not.toContain(sentinel);
      expect(JSON.stringify(Object.fromEntries(response.headers))).not.toContain(sentinel);
      expect(response.headers.get('cache-control')).toContain('no-store');
    }
    for (const log of logs) expect(log).not.toHaveBeenCalled();
  } finally {
    for (const log of logs) log.mockRestore();
  }
});

it.each([
  ['42', '42'],
  ['179751277461411', '60'],
  ['private-diagnostic', null],
])('normalizes the provider retry delay %s', async (delay, expected) => {
  const route = gated(async () =>
    Response.json({ message: 'private-diagnostic' }, { status: 429, headers: { 'X-Retry-After': delay } }),
  );
  const response = await route(new Request(origin + '/api/auth/oauth2/token', { method: 'POST' }));
  expect(response.status).toBe(429);
  expect(response.headers.get('Retry-After')).toBe(expected);
  expect(response.headers.has('X-Retry-After')).toBe(false);
  expect(await response.json()).toEqual({ error: 'temporarily_unavailable' });
});

it('passes successful token responses privately and bounds streamed input before processing', async () => {
  const handler = vi.fn(async () =>
    Response.json(
      { access_token: 'synthetic' },
      { headers: { 'set-cookie': 'private', 'x-internal': 'private' } },
    ),
  );
  const run = gated(handler);
  const response = await run(post());
  expect(await response.json()).toEqual({ access_token: 'synthetic' });
  expect(response.headers.get('set-cookie')).toBeNull();
  expect(response.headers.get('x-internal')).toBeNull();
  expect((await run(post('a'.repeat(16385)))).status).toBe(413);
  expect(handler).toHaveBeenCalledTimes(1);
});

it('uses the configured HTTPS origin behind a proxy and refuses a different host', async () => {
  const serve = vi.fn(async (_provider: AIProvider, request: Request) =>
    Response.json({ url: request.url, body: await request.text() }),
  );
  const route = gated(serve);
  const request = (host: string) =>
    new Request('http://127.0.0.1:3100/api/auth/oauth2/token', {
      method: 'POST',
      headers: { host, 'x-forwarded-host': 'other.test' },
      body: 'test',
    });
  const response = await route(request('example.test'));
  expect(await response.json()).toEqual({ url: origin + '/api/auth/oauth2/token', body: 'test' });
  expect((await route(request('other.test'))).status).toBe(400);
  expect(serve).toHaveBeenCalledTimes(1);
});
