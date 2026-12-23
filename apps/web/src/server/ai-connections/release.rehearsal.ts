/** Exercise the production build exclusively on loopback with the disposable storage fixture. */
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import { once } from 'node:events';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { request } from 'node:http';
import { createServer } from 'node:https';
import { createRequire } from 'node:module';
import { createServer as tcp } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { aiConnectionsSchema } from '@salesmora/contracts';
import { chromium } from '@playwright/test';

const host = '127.0.0.1';
const random = () => randomBytes(32).toString('base64url');
const root = fileURLToPath(new URL('../../../', import.meta.url));

export async function runBrowser(database: string, secret: string, password: string) {
  const db = new URL(database);
  assert.ok(['localhost', host].includes(db.hostname) && /^\/ai_storage_[a-f0-9]+_test$/.test(db.pathname));
  const temporary = mkdtempSync(join(tmpdir(), 'salesmora-https-'));
  const probe = tcp();
  try {
    probe.listen(0, host);
    await once(probe, 'listening');
    const address = probe.address();
    assert.ok(address && typeof address !== 'string');
    const port = address.port;
    await new Promise<void>((resolve) => probe.close(() => resolve()));
    execFileSync(
      'openssl',
      [
        'req',
        '-x509',
        '-newkey',
        'rsa:2048',
        '-nodes',
        '-keyout',
        'local.key',
        '-out',
        'local.pem',
        '-days',
        '1',
        '-subj',
        '/CN=127.0.0.1',
        '-addext',
        'subjectAltName=IP:127.0.0.1',
      ],
      { cwd: temporary, stdio: 'ignore' },
    );
    const proxy = createServer(
      { key: readFileSync(join(temporary, 'local.key')), cert: readFileSync(join(temporary, 'local.pem')) },
      (req, res) => {
        const upstream = request(
          {
            hostname: host,
            port,
            path: req.url,
            method: req.method,
            headers: { ...req.headers, 'x-forwarded-proto': 'https', 'x-forwarded-host': req.headers.host },
          },
          (result) => {
            res.writeHead(result.statusCode ?? 500, result.headers);
            result.pipe(res);
          },
        );
        upstream.on('error', () => res.writeHead(502).end());
        req.pipe(upstream);
      },
    );
    proxy.listen(0, host);
    await once(proxy, 'listening');
    try {
      const address = proxy.address();
      assert.ok(address && typeof address !== 'string');
      const origin = 'https://' + host + ':' + address.port;
      for (const on of [true, false]) {
        const child = spawn(
          process.execPath,
          [
            createRequire(import.meta.url).resolve('next/dist/bin/next'),
            'start',
            '--hostname',
            host,
            '--port',
            String(port),
          ],
          {
            cwd: root,
            env: {
              PATH: process.env.PATH,
              HOME: process.env.HOME,
              NEXT_TELEMETRY_DISABLED: '1',
              NODE_ENV: 'production',
              SALESMORA_TEST_SERVER: '1',
              SALESMORA_E2E_DIST_DIR: '.next-e2e-ai-release',
              BETTER_AUTH_URL: origin,
              BETTER_AUTH_SECRET: secret,
              DATABASE_URL: database,
              TERMS_VERSION: 'test',
              BILLING_SANDBOX_ENABLED: 'true',
              FEATURE_GUIDE_AUTO_OPEN: 'false',
              AI_CONNECTIONS_OAUTH_ENABLED: String(on),
              AI_CONNECTIONS_MCP_ENABLED: String(on),
            },
          },
        );
        const closed = once(child, 'close');
        let output = '';
        child.stdout.on('data', (chunk) => (output += chunk));
        child.stderr.on('data', (chunk) => (output += chunk));
        const sentinels = [secret, password, 'test@example.test'];
        try {
          for (let i = 0; i < 150 && !output.includes('Ready in') && child.exitCode === null; i++)
            await delay(100);
          assert.ok(output.includes('Ready in'), 'Next.js failed to start');
          await exercise(origin, password, on, sentinels);
        } finally {
          child.kill();
          await closed;
          assert.ok(!sentinels.some((value) => output.includes(value)), 'Fixture data found in Next logs');
        }
      }
    } finally {
      proxy.close();
      proxy.closeAllConnections();
    }
  } finally {
    probe.close();
    rmSync(temporary, { recursive: true, force: true });
  }
}

async function exercise(origin: string, password: string, on: boolean, sentinels: string[]) {
  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  let step = 'discovery';
  try {
    const context = await browser.newContext({ ignoreHTTPSErrors: true, serviceWorkers: 'block' });
    // A desktop or hosted client never receives the browser's session cookies.
    const agent = await browser.newContext({ ignoreHTTPSErrors: true });
    const api = agent.request;
    const resource = origin + '/api/mcp';
    const metadata = await api.get(origin + '/.well-known/oauth-authorization-server');
    assert.equal(metadata.status(), on ? 200 : 404);
    assert.equal((await api.post(resource)).status(), on ? 401 : 404);
    if (!on) {
      assert.equal((await api.post(origin + '/api/auth/oauth2/token')).status(), 404);
      console.log('PASS local rollback closes discovery, token and MCP routes');
      return;
    }
    const page = await context.newPage();
    page.setDefaultTimeout(10000);
    let callback: URL | undefined;
    await page.route('**/*', async (route) => {
      const url = new URL(route.request().url());
      if (url.origin === origin) return route.continue();
      if (url.searchParams.has('code')) callback = url;
      return route.fulfill({ status: 200, body: 'Local callback intercepted' });
    });
    for (const [app, redirect_uri] of [
      ['Claude', 'https://claude.ai/api/mcp/auth_callback'],
      ['ChatGPT', 'https://chatgpt.com/connector_platform_oauth_redirect'],
      ['Codex', 'http://127.0.0.1:41807/callback'],
    ]) {
      callback = undefined;
      step = app + ' registration';
      const registered = await api.post(origin + '/api/auth/oauth2/register', {
        data: {
          application_type: app === 'Codex' ? 'native' : 'web',
          redirect_uris: [redirect_uri],
          token_endpoint_auth_method: 'none',
        },
      });
      assert.ok(registered.ok());
      const { client_id } = await registered.json();
      const code_verifier = random(),
        state = random();
      sentinels.push(code_verifier, state);
      const query = new URLSearchParams({
        client_id,
        redirect_uri,
        resource,
        state,
        response_type: 'code',
        code_challenge_method: 'S256',
        code_challenge: createHash('sha256').update(code_verifier).digest('base64url'),
      });
      step = app + ' authorization';
      const authorized = await page.goto(origin + '/api/auth/oauth2/authorize?' + query);
      step += ' HTTP ' + authorized?.status();
      assert.equal(authorized?.status(), 200);
      if (app === 'Claude') {
        step = 'browser login';
        await page.locator('input[name=email]').fill('test@example.test');
        await page.locator('input[name=password]').fill(password);
        await page.getByRole('button', { name: 'Sign in', exact: true }).click();
      }
      step = app + ' consent';
      await page.waitForURL(origin + '/ai-connections/consent?**');
      const connect = page.getByRole('button', { name: 'Connect', exact: true });
      if (app === 'Codex') {
        await connect.waitFor();
        assert.ok(await connect.isDisabled());
        await page.getByRole('checkbox').check();
      }
      await connect.click();
      step = app + ' callback';
      await page.waitForURL(redirect_uri + '?**');
      const target = callback as URL | undefined;
      assert.ok(
        target &&
          target.origin + target.pathname === redirect_uri &&
          target.searchParams.get('state') === state,
      );
      const code = target.searchParams.get('code')!;
      sentinels.push(code);
      step = app + ' token';
      const token = await api.post(origin + '/api/auth/oauth2/token', {
        form: { grant_type: 'authorization_code', client_id, resource, redirect_uri, code_verifier, code },
      });
      step += ' HTTP ' + token.status();
      assert.ok(token.ok());
      const { access_token, refresh_token } = await token.json();
      sentinels.push(access_token, refresh_token);
      step = app + ' tool';
      const response = await api.post(resource, {
        headers: { authorization: 'Bearer ' + access_token, accept: 'application/json, text/event-stream' },
        data: {
          jsonrpc: '2.0',
          id: 1,
          method: 'tools/call',
          params: { name: 'search_leads', arguments: {} },
        },
      });
      assert.ok(response.ok() && JSON.parse((await response.json()).result.content[0].text).total === 0);
      step = app + ' renewal';
      const renew = (value: string) =>
        api.post(origin + '/api/auth/oauth2/token', {
          form: { grant_type: 'refresh_token', client_id, resource, refresh_token: value },
        });
      const renewed = await renew(refresh_token);
      assert.ok(renewed.ok());
      const next = await renewed.json();
      assert.ok(next.refresh_token && next.refresh_token !== refresh_token);
      sentinels.push(next.access_token, next.refresh_token);
      step = app + ' disconnect';
      const management = origin + '/api/ai-connections';
      const list = await context.request.get(
        management +
          '?workspace=' +
          JSON.parse(Buffer.from(access_token.split('.')[1], 'base64url').toString()).workspace,
      );
      const data = aiConnectionsSchema.parse(await list.json());
      const connection = data.members[0].connections[0];
      assert.equal(data.used, 1);
      assert.equal(connection.application, app.toLowerCase());
      const removed = await context.request.post(management, {
        headers: { origin },
        data: { action: 'disconnect', workspaceId: data.workspaceId, connectionId: connection.id },
      });
      assert.ok(removed.ok());
      const denied = await renew(next.refresh_token);
      assert.equal(denied.status(), 400);
      assert.equal((await denied.json()).error, 'invalid_grant');
      console.log(
        'PASS local browser consent, intercepted ' + app + ' callback, token, search, renewal and disconnect',
      );
    }
  } catch (error) {
    throw Error(
      'Local release check failed during ' +
        step +
        ' (' +
        (error instanceof Error ? error.name : 'unknown') +
        ')',
    );
  } finally {
    await browser.close();
  }
}
