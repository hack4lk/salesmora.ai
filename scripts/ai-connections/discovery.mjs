// Loopback only. Stop at the authorization URL, before opening a browser or exchanging credentials.
import { createServer } from 'node:http';
import { spawn, execFileSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
const client = process.argv[2];
if (!['codex', 'claude'].includes(client)) throw new Error('Choose codex or claude.');
const codexPolicy =
  client === 'codex' ? await import('../../apps/web/src/server/ai-connections/clients.ts') : undefined;
let registeredRedirect;
const home = mkdtempSync(join(tmpdir(), 'salesmora-discovery-'));
const env = {
  PATH: process.env.PATH,
  HOME: home,
  CODEX_HOME: home,
  CLAUDE_CONFIG_DIR: home,
  CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: '1',
  DISABLE_AUTOUPDATER: '1',
};
const server = createServer(async (req, res) => {
  const path = new URL(req.url, base).pathname;
  console.log(req.method, path);
  res.setHeader('Content-Type', 'application/json');
  const send = (x) => res.end(JSON.stringify(x));
  if (path === '/mcp') {
    res.writeHead(401, {
      'WWW-Authenticate': 'Bearer resource_metadata="' + base + '/.well-known/oauth-protected-resource/mcp"',
    });
    return send({});
  }
  if (path.startsWith('/.well-known/oauth-protected-resource'))
    return send({ resource: base + '/mcp', authorization_servers: [base] });
  if (path === '/.well-known/oauth-authorization-server')
    return send({
      issuer: base,
      authorization_endpoint: base + '/authorize',
      token_endpoint: base + '/token',
      registration_endpoint: base + '/register',
      response_types_supported: ['code'],
      code_challenge_methods_supported: ['S256'],
      scopes_supported: ['offline_access'],
    });
  if (path === '/register') {
    let body = '';
    for await (const c of req) body += c;
    const d = JSON.parse(body);
    if (
      codexPolicy &&
      d.application_type === 'native' &&
      d.token_endpoint_auth_method === 'none' &&
      d.redirect_uris.length === 1 &&
      codexPolicy.aiApplicationForRedirect(d.redirect_uris[0]) === 'codex'
    ) {
      registeredRedirect = d.redirect_uris[0];
    }
    console.log({
      fields: Object.keys(d),
      application_type: d.application_type,
      auth: d.token_endpoint_auth_method,
      loopback: new URL(d.redirect_uris[0]).hostname,
      callbackWithNonce: /^\/callback\/[A-Za-z0-9_-]+$/.test(new URL(d.redirect_uris[0]).pathname),
      explicitPort: Boolean(new URL(d.redirect_uris[0]).port),
      redirectCount: d.redirect_uris.length,
    });
    res.writeHead(201);
    return send({ ...d, client_id: 'local-fixture' });
  }
  res.writeHead(404);
  send({});
});
server.listen(0, '127.0.0.1', run);
let base;
function run() {
  base = 'http://127.0.0.1:' + server.address().port;
  if (client === 'claude') {
    execFileSync(client, ['mcp', 'add', '--transport', 'http', 'fixture', base + '/mcp'], {
      cwd: home,
      env,
      timeout: 15000,
    });
  } else writeFileSync(join(home, 'config.toml'), '[mcp_servers.fixture]\nurl="' + base + '/mcp"\n');
  const proc = spawn(client, ['mcp', 'login', 'fixture', '--no-browser'], {
    cwd: home,
    env,
    timeout: 10000,
    stdio: ['inherit', 'pipe', 'pipe'],
  });
  let log = '',
    passed = false;
  function receive(chunk) {
    log += chunk;
    const url = log.match(/http:\/\/127\.0\.0\.1:\d+\/authorize\?[^\s]+/);
    if (url && !passed) {
      const q = new URL(url[0]).searchParams;
      const candidate = codexPolicy?.aiAuthorizationRequest(q, base + '/mcp');
      const policyMatches = candidate?.application === 'codex' && candidate.redirect === registeredRedirect;
      passed =
        (!codexPolicy || policyMatches) &&
        q.get('resource') === base + '/mcp' &&
        q.get('code_challenge_method') === 'S256' &&
        q.has('code_challenge') &&
        q.has('state');
      console.log({
        resource: q.get('resource') === base + '/mcp',
        pkce: q.get('code_challenge_method'),
        scope: q.get('scope'),
        ...(codexPolicy ? { policyMatches } : {}),
      });
      proc.kill();
    }
  }
  proc.stdout.on('data', receive);
  proc.stderr.on('data', receive);
  proc.on('close', () => {
    rmSync(home, { recursive: true, force: true });
    server.close();
    if (!passed) {
      console.error('Discovery or authorization request check failed');
      process.exitCode = 1;
    }
  });
}
