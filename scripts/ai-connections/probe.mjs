// Isolated, in-memory test only. Never expose open registration or fixture grants on a network.
import { betterAuth } from 'better-auth';
import { jwt } from 'better-auth/plugins';
import { oauthProvider } from '@better-auth/oauth-provider';
import { randomBytes, createHash } from 'node:crypto';
import { jwtVerify, createLocalJWKSet } from 'jose';
import assert from 'node:assert/strict';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { WebStandardStreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { z } from 'zod';
const random = () => randomBytes(32).toString('base64url');
const origin = 'https://fixture.example.test',
  baseURL = origin + '/api/auth',
  resource = origin + '/api/mcp';
let role = 'office';
const auth = betterAuth({
  baseURL: origin,
  secret: random(),
  emailAndPassword: { enabled: true },
  plugins: [
    jwt(),
    oauthProvider({
      loginPage: '/login',
      consentPage: '/consent',
      resources: [resource],
      clientRegistrationDefaultResources: [resource],
      accessTokenExpiresIn: 900,
      allowDynamicClientRegistration: true,
      allowUnauthenticatedClientRegistration: true,
      postLogin: {
        page: '/choose',
        shouldRedirect: async () => false,
        consentReferenceId: async () => 'fixture-workspace',
      },
      customAccessTokenClaims: async ({ referenceId }) => ({ role, workspace: referenceId }),
    }),
  ],
});
let cookie = '';
async function request(path, body, session = false) {
  const form = body instanceof URLSearchParams;
  const res = await auth.handler(
    new Request(baseURL + path, {
      method: body ? 'POST' : 'GET',
      headers: {
        ...(session ? { cookie, origin } : {}),
        ...(body ? { 'content-type': form ? 'application/x-www-form-urlencoded' : 'application/json' } : {}),
      },
      body: form ? body : JSON.stringify(body),
    }),
  );
  if (path === '/sign-up/email')
    cookie = res.headers
      .getSetCookie()
      .map((x) => x.split(';')[0])
      .join('; ');
  if (res.headers.has('location')) return { url: res.headers.get('location') };
  const data = await res.json();
  if (!res.ok)
    throw Error([path.split('?')[0], res.status, data.error, data.error_description, data.message].join(' '));
  return data;
}
await request('/sign-up/email', { name: 'Fixture', email: 'fixture@example.test', password: random() }, true);
// Replay the observed callback host and scope differences. These are SDK tests.
const profile = process.argv[2] ?? 'sdk';
assert.ok(['sdk', 'claude', 'codex'].includes(profile));
const redirect_uri =
  profile === 'claude' ? 'http://localhost:49123/callback' : 'http://127.0.0.1:49123/callback';
const scopes =
  profile === 'claude' ? {} : { scope: profile === 'codex' ? 'offline_access' : 'openid offline_access' };
const { client_id } = await request('/oauth2/register', {
  application_type: 'native',
  client_name: 'Local probe',
  redirect_uris: [redirect_uri],
  grant_types: ['authorization_code', 'refresh_token'],
  response_types: ['code'],
  token_endpoint_auth_method: 'none',
  ...scopes,
});
const code_verifier = random(),
  state = random();
const q = new URLSearchParams({
  client_id,
  redirect_uri,
  response_type: 'code',
  ...scopes,
  resource,
  state,
  code_challenge_method: 'S256',
  code_challenge: createHash('sha256').update(code_verifier).digest('base64url'),
});
const page = new URL((await request('/oauth2/authorize?' + q, undefined, true)).url, origin);
assert.equal(page.pathname, '/consent', page.searchParams.get('error_description') || 'consent expected');
const result = await request('/oauth2/consent', { accept: true, oauth_query: page.search.slice(1) }, true);
const callback = new URL(result.url);
assert.equal(callback.searchParams.get('state'), state);
assert.equal(callback.origin + callback.pathname, redirect_uri);
const code = callback.searchParams.get('code');
assert.ok(code);
const token = (params) => request('/oauth2/token', new URLSearchParams({ client_id, resource, ...params }));
const issued = await token({ grant_type: 'authorization_code', redirect_uri, code, code_verifier });
const keys = createLocalJWKSet(await request('/jwks'));
async function check(tokens) {
  const { payload } = await jwtVerify(tokens.access_token, keys, { issuer: baseURL, audience: resource });
  assert.equal(payload.exp - payload.iat, 900);
  assert.equal(payload.role, role);
  assert.equal(payload.workspace, 'fixture-workspace');
  assert.ok(tokens.refresh_token);
  return payload;
}
const original = await check(issued);
role = 'field';
const renewed = await token({ grant_type: 'refresh_token', refresh_token: issued.refresh_token });
assert.notEqual(issued.refresh_token, renewed.refresh_token);
await check(renewed);
console.log('PASS PKCE, consent, JWT, 900s, rotated refresh, updated role');
// Exercise the transport only. The fixture predicate is not SalesMora authorization.
const rows = Array.from({ length: 120 }, (_, id) => ({ id, assigned: id % 2 === 0 }));
async function localFetch(url, init) {
  const request = new Request(url, init);
  assert.equal(request.url, resource);
  let payload;
  if (!request.headers.get('authorization')?.startsWith('Bearer '))
    return new Response(null, { status: 401 });
  try {
    ({ payload } = await jwtVerify(request.headers.get('authorization').slice(7), keys, {
      issuer: baseURL,
      audience: resource,
    }));
  } catch {
    return new Response(null, { status: 401 });
  }
  const server = new McpServer({ name: 'fixture', version: '1' });
  server.registerTool(
    'search_leads',
    { inputSchema: { limit: z.number().int().min(1).max(100).default(25) } },
    async ({ limit }) => {
      const visible = rows.filter(
        (row) => payload.role === 'office' || (payload.role === 'field' && row.assigned),
      );
      return { content: [{ type: 'text', text: JSON.stringify(visible.slice(0, limit)) }] };
    },
  );
  const transport = new WebStandardStreamableHTTPServerTransport({
    sessionIdGenerator: undefined,
    enableJsonResponse: true,
  });
  await server.connect(transport);
  try {
    return await transport.handleRequest(request);
  } finally {
    await server.close();
  }
}
assert.equal((await localFetch(resource, {})).status, 401);
for (const tokens of [issued, renewed]) {
  const client = new Client({ name: 'test', version: '1' });
  const transport = new StreamableHTTPClientTransport(new URL(resource), {
    fetch: localFetch,
    requestInit: { headers: { Authorization: 'Bearer ' + tokens.access_token } },
  });
  await client.connect(transport);
  assert.deepEqual(
    (await client.listTools()).tools.map((t) => t.name),
    ['search_leads'],
  );
  const search = (args) => client.callTool({ name: 'search_leads', arguments: args });
  assert.equal(JSON.parse((await search({})).content[0].text).length, 25);
  const page = JSON.parse((await search({ limit: 100 })).content[0].text);
  assert.equal(page.length, tokens === issued ? 100 : 60);
  if (tokens === renewed) assert.ok(page.every((row) => row.assigned));
  assert.equal((await search({ limit: 101 })).isError, true);
  await client.close();
}
await assert.rejects(
  jwtVerify(issued.access_token, keys, { audience: resource, currentDate: new Date(original.exp * 1000) }),
  { code: 'ERR_JWT_EXPIRED' },
);
await assert.rejects(jwtVerify(issued.access_token, keys, { audience: origin }), {
  code: 'ERR_JWT_CLAIM_VALIDATION_FAILED',
});
console.log('PASS Streamable HTTP SDK discovery, bounded reads, old/new grants, expiration and audience');
await assert.rejects(
  token({ grant_type: 'refresh_token', refresh_token: issued.refresh_token }),
  /invalid_grant/,
);
console.log('PASS spent refresh token rejected');
