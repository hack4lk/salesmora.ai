/** Local integration test only. Never expose a route that approves requests automatically. */
import { randomUUID } from 'node:crypto';
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:https';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { setTimeout as delay } from 'node:timers/promises';
import { createLocalJWKSet, jwtVerify } from 'jose';
import { createMcpHandler } from './mcp';
import { permissionIds } from '@salesmora/contracts';
import { changeAIConnection, listAIConnections, type Knex, type createAuthPool } from '@salesmora/data';
import { createAIProvider } from './provider';
import { aiAuthorizationRequest } from './clients';

type Fixture = { workspaceId: string; userId: string; sessionId: string; cookie: string };
type Provider = ReturnType<typeof createAIProvider>;

function certificate(home: string) {
  const run = (...args: string[]) => execFileSync('openssl', args, { cwd: home, stdio: 'ignore' });
  run(
    'req',
    '-x509',
    '-newkey',
    'rsa:2048',
    '-nodes',
    '-keyout',
    'ca.key',
    '-out',
    'ca.pem',
    '-days',
    '1',
    '-subj',
    '/CN=SalesMora fixture CA',
    '-addext',
    'basicConstraints=critical,CA:TRUE',
  );
  run(
    'req',
    '-newkey',
    'rsa:2048',
    '-nodes',
    '-keyout',
    'key.pem',
    '-out',
    'local.csr',
    '-subj',
    '/CN=127.0.0.1',
  );
  writeFileSync(join(home, 'extensions'), 'subjectAltName=IP:127.0.0.1\nextendedKeyUsage=serverAuth\n');
  run(
    'x509',
    '-req',
    '-in',
    'local.csr',
    '-CA',
    'ca.pem',
    '-CAkey',
    'ca.key',
    '-CAcreateserial',
    '-days',
    '1',
    '-out',
    'local.pem',
    '-extfile',
    'extensions',
  );
  return { key: readFileSync(join(home, 'key.pem')), cert: readFileSync(join(home, 'local.pem')) };
}

function cli(home: string, ...args: string[]) {
  const ca = join(home, 'ca.pem');
  const child = spawn('codex', args, {
    cwd: home,
    timeout: 30000,
    env: {
      NODE_ENV: 'test',
      HOME: home,
      CODEX_HOME: home,
      PATH: process.env.PATH,
      SSL_CERT_FILE: ca,
      CODEX_CA_CERTIFICATE: ca,
    },
  });
  child.stderr.resume();
  return child;
}

// Only follow the authorization URL printed by this child process. Requests
// arriving on the test HTTPS listener never have access to the fixture cookie.
async function login(home: string, provider: Provider, fixture: Fixture) {
  const origin = new URL(provider.resource).origin;
  const child = cli(home, 'mcp', 'login', 'fixture', '--no-browser');
  const closed = once(child, 'close');
  const url = new Promise<URL>((resolve, reject) => {
    for (const input of [child.stdout, child.stderr]) {
      createInterface({ input }).on('line', (line) => {
        const address = line
          .split(/\s+/)
          .find((part) => part.startsWith(origin + '/api/auth/oauth2/authorize?'));
        if (address) resolve(new URL(address));
      });
    }
    closed.then(() => reject(Error('CLI closed before authorization')), reject);
  });
  try {
    const target = await url;
    const request = aiAuthorizationRequest(target.searchParams, provider.resource);
    assert.ok(request?.application === 'codex', 'Unexpected CLI authorization');
    const start = await provider.authorize(new Request(target));
    const page = new URL(start.headers.get('location') ?? (await start.json()).url, origin);
    assert.equal(page.pathname, provider.loginPage);
    const continuation = await provider.resumeLogin(
      new Request(page, { headers: { cookie: fixture.cookie } }),
      page.search.slice(1),
    );
    const consent = new URL(continuation.headers.get('location') ?? (await continuation.json()).url, origin);
    assert.equal(consent.pathname, provider.consentPage);
    const query = consent.search.slice(1);
    const review = await provider.reviewConsent(query, fixture.sessionId);
    assert.equal(review?.application, 'codex');
    const decision = await provider.consent(
      new Request(origin + '/api/ai-connections/consent', {
        method: 'POST',
        headers: { origin, cookie: fixture.cookie },
      }),
      { userId: fixture.userId, workspaceId: fixture.workspaceId, sessionId: fixture.sessionId, query },
      { accept: true, confirmedLocalCodex: true },
    );
    assert.ok(decision.ok, 'Fixture consent failed');
    const callback = new URL((await decision.json()).url);
    assert.ok(
      callback.origin + callback.pathname === request.redirect &&
        callback.searchParams.has('code') &&
        callback.searchParams.get('state') === target.searchParams.get('state') &&
        callback.searchParams.get('iss') === origin,
      'Unexpected callback',
    );
    const response = await fetch(callback, { redirect: 'manual', signal: AbortSignal.timeout(8000) });
    await response.body?.cancel();
    assert.equal((await closed)[0], 0, 'Codex login failed');
  } finally {
    child.kill();
  }
}

async function callTool(home: string) {
  const child = cli(home, 'app-server');
  const closed = once(child, 'close');
  const replies = createInterface({ input: child.stdout })[Symbol.asyncIterator]();
  const send = (message: object) => child.stdin.write(JSON.stringify(message) + '\n');
  let id = 0;
  async function call(method: string, params: object) {
    send({ id: ++id, method, params });
    for (;;) {
      const { value, done } = await replies.next();
      if (done) throw Error('CLI closed during ' + method);
      const message = JSON.parse(value);
      if (message.method || message.id !== id) continue;
      if (message.error) throw Error('CLI request failed: ' + method);
      return message.result;
    }
  }
  try {
    await call('initialize', {
      clientInfo: { name: 'salesmora_fixture', version: '1' },
      capabilities: { experimentalApi: true },
    });
    send({ method: 'initialized' });
    const start = await call('thread/start', {
      ephemeral: true,
      cwd: home,
      sandbox: 'read-only',
      approvalPolicy: 'never',
    });
    const threadId = start.thread.id;
    const status = await call('mcpServerStatus/list', {
      threadId,
      serverName: 'fixture',
      detail: 'toolsAndAuthOnly',
    });
    assert.ok(
      status.data.some((s: { tools: Record<string, unknown> }) => s.tools.search_leads),
      'Tool discovery failed',
    );
    const response = await call('mcpServer/tool/call', {
      threadId,
      server: 'fixture',
      tool: 'search_leads',
      arguments: {},
    });
    assert.ok(
      !response.isError && JSON.parse(response.content[0]?.text).total === 0,
      'Fixture tool call failed',
    );
    const action = async (tool: string, args: object) => {
      const result = await call('mcpServer/tool/call', {
        threadId,
        server: 'fixture',
        tool,
        arguments: args,
      });
      assert.ok(!result.isError, 'Failed synthetic ' + tool);
      return JSON.parse(result.content[0].text);
    };
    const create = {
      submissionId: randomUUID(),
      lead: {
        name: 'Synthetic lead',
        service: 'Repair',
        email: '',
        phone: '',
        address: '',
        details: '',
        notes: '',
        stage: 'new',
        source: 'other',
        ownerId: '',
      },
    };
    const created = await action('create_lead', create);
    assert.equal(created.created, true);
    assert.equal((await action('create_lead', create)).created, false);
    const leadId = created.id;
    const updated = await action('update_lead', {
      leadId,
      expectedVersion: 1,
      submissionId: randomUUID(),
      values: { service: 'Service visit' },
    });
    assert.equal(updated.version, 2);
    assert.equal((await action('get_lead', { leadId })).service, 'Service visit');
  } finally {
    child.kill();
    await closed;
  }
}

export async function runCodex(
  db: Knex,
  pool: ReturnType<typeof createAuthPool>,
  secret: string,
  fixture: Fixture,
) {
  const home = mkdtempSync(join(tmpdir(), 'salesmora-codex-'));
  try {
    const server = createServer(certificate(home));
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    try {
      const address = server.address();
      assert.ok(address && typeof address !== 'string');
      const origin = 'https://127.0.0.1:' + address.port;
      const provider = createAIProvider(db, pool, origin, secret, permissionIds);
      const metadata = await provider.metadata();
      const resource = provider.resource;
      const serve = createMcpHandler(db, provider, permissionIds);
      let keys: ReturnType<typeof createLocalJWKSet> | undefined;
      let checked = false;
      let refreshed = false;
      let issued = false;
      async function mcp(request: Request) {
        const bearer = request.headers.get('authorization');
        if (!bearer?.startsWith('Bearer ')) return serve(request);
        keys ??= createLocalJWKSet(await (await provider.jwks()).json());
        const token = bearer.slice(7);
        const validation = { issuer: origin, audience: resource, algorithms: ['EdDSA'] };
        const { payload } = await jwtVerify(token, keys, validation);
        assert.equal(payload.exp! - payload.iat!, 900);
        assert.ok(
          payload.sub === fixture.userId &&
            payload.workspace === fixture.workspaceId &&
            payload.application === 'codex',
        );
        assert.equal((payload.grants as Record<string, string>)['leads.read'], 'workspace');
        if (!checked) {
          const expires = payload.exp! * 1000;
          await jwtVerify(token, keys, { ...validation, currentDate: new Date(expires - 1000) });
          await assert.rejects(jwtVerify(token, keys, { ...validation, currentDate: new Date(expires) }), {
            code: 'ERR_JWT_EXPIRED',
          });
          await assert.rejects(jwtVerify(token, keys, { ...validation, audience: origin }), {
            code: 'ERR_JWT_CLAIM_VALIDATION_FAILED',
          });
          const parts = token.split('.');
          parts[2] = (parts[2][0] === 'a' ? 'b' : 'a') + parts[2].slice(1);
          await assert.rejects(jwtVerify(parts.join('.'), keys, validation), {
            code: 'ERR_JWS_SIGNATURE_VERIFICATION_FAILED',
          });
          checked = true;
        }
        return serve(request);
      }
      async function handle(request: Request) {
        switch (new URL(request.url).pathname) {
          case '/api/mcp':
            return mcp(request);
          case '/.well-known/oauth-protected-resource':
          case '/.well-known/oauth-protected-resource/api/mcp':
            return Response.json(provider.resourceMetadata);
          case '/.well-known/oauth-authorization-server':
            return Response.json(metadata);
          case '/api/auth/oauth2/register':
            return provider.register(request);
          case '/api/auth/oauth2/token': {
            const grant = (await request.clone().formData()).get('grant_type');
            const result = await provider.token(request);
            if (!result.ok) return result;
            if (grant === 'refresh_token') {
              refreshed = true;
              return result;
            }
            // Accelerate only the CLI's refresh timer. The actual signed JWT
            // stays unchanged and its exact expiry boundary is checked above.
            const tokens = await result.json();
            assert.equal(tokens.expires_in, 900);
            issued = true;
            return Response.json({ ...tokens, expires_in: 1 }, { headers: { 'Cache-Control': 'no-store' } });
          }
          default:
            return new Response(null, { status: 404 });
        }
      }
      server.on('request', async (req, res) => {
        try {
          if (req.headers.host !== address.address + ':' + address.port || !req.url?.startsWith('/')) {
            res.writeHead(400).end();
            return;
          }
          const chunks: Buffer[] = [];
          for await (const chunk of req) chunks.push(chunk);
          const headers = new Headers();
          for (const name of ['authorization', 'content-type', 'accept', 'mcp-protocol-version'])
            if (typeof req.headers[name] === 'string') headers.set(name, req.headers[name]);
          const request = new Request(origin + req.url, {
            method: req.method,
            headers,
            body: chunks.length ? Buffer.concat(chunks) : undefined,
          });
          const result = await handle(request);
          const path = new URL(request.url).pathname;
          const route = ['/api/mcp', '/api/auth/oauth2/register', '/api/auth/oauth2/token'].includes(path)
            ? path
            : 'discovery';
          const version = headers.get('mcp-protocol-version') ?? '';
          console.log(req.method, route, result.status, /^\d{4}-\d{2}-\d{2}$/.test(version) ? version : '');
          res
            .writeHead(result.status, Object.fromEntries(result.headers))
            .end(Buffer.from(await result.arrayBuffer()));
        } catch {
          console.error('Fixture request failed');
          res.writeHead(500).end();
        }
      });
      writeFileSync(
        join(home, 'config.toml'),
        'mcp_oauth_credentials_store = "file"\n[analytics]\nenabled=false\n[mcp_servers.fixture]\nurl="' +
          resource +
          '"\n',
      );
      await login(home, provider, fixture);
      assert.ok(issued);
      await delay(1500);
      const identity = { workspaceId: fixture.workspaceId, userId: fixture.userId };
      const state = await listAIConnections(db, identity);
      assert.equal(state.used, 1);
      assert.equal(state.members[0].connections[0].application, 'codex');
      await callTool(home);
      assert.ok(checked);
      assert.ok(refreshed, 'Codex did not renew its access token');
      await changeAIConnection(db, identity, {
        action: 'disconnect',
        workspaceId: fixture.workspaceId,
        connectionId: state.members[0].connections[0].id,
      });
      assert.equal((await listAIConnections(db, identity)).used, 0);
      console.log(
        'PASS Codex OAuth login and renewal, JWT signature, expiry and audience, SDK discovery, search, creation, retry, edit, detail and disconnect.',
      );
    } finally {
      server.close();
      server.closeAllConnections();
    }
  } finally {
    rmSync(home, { recursive: true, force: true });
  }
}
