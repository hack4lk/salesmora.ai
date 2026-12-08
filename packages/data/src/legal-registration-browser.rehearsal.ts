import { spawn } from 'node:child_process';
import { randomBytes, randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import { rm } from 'node:fs/promises';
import { createServer } from 'node:http';
import { fileURLToPath } from 'node:url';
import { createDatabase } from './database';
import { migrateFreshBaseline } from './baseline-runner';
import { applyRuntimeGrants } from './runtime-roles';
import { createStreamingFileEncryption } from './files/encryption';

const root = fileURLToPath(new URL('../../../', import.meta.url));
const env = fileURLToPath(new URL('../../../.env.local', import.meta.url));
if (existsSync(env)) process.loadEnvFile(env);
const connection = process.env.TEST_DATABASE_URL;
if (!connection || connection === process.env.DATABASE_URL ||
    !new URL(connection).pathname.endsWith('_test') ||
    !['localhost', '127.0.0.1'].includes(new URL(connection).hostname)) {
  throw Error('A separate local TEST_DATABASE_URL ending in _test is required.');
}
const suffix = randomUUID().replaceAll('-', '');
const name = `legal_registration_e2e_${suffix}_test`;
const url = new URL(connection);
url.pathname = `/${name}`;
const appConnection = process.env.TEST_APP_DATABASE_URL;
if (!appConnection || new URL(appConnection).hostname !== new URL(connection).hostname ||
    new URL(appConnection).pathname !== new URL(connection).pathname) {
  throw Error('A runtime TEST_APP_DATABASE_URL for the local test database is required.');
}
const appURL = new URL(appConnection);
appURL.pathname = `/${name}`;
const dist = `.next-e2e-legal-${suffix}`;
const distPath = fileURLToPath(new URL(`../../../apps/web/${dist}`, import.meta.url));
const results = `.test-results-legal-${suffix}`;
const resultsPath = fileURLToPath(new URL(`../../../apps/web/${results}`, import.meta.url));
if (existsSync(distPath) || existsSync(resultsPath)) throw Error('An isolated browser output directory already exists.');
const owner = createDatabase(connection);
const exportId = randomUUID();
const exportKey = randomBytes(32);
const exportFile = Buffer.from('Fictional encrypted export rehearsal');
const encryption = createStreamingFileEncryption(exportKey);
const ciphertext = Buffer.concat([encryption.cipher.update(exportFile), encryption.cipher.final()]);
const exportServer = createServer((request, response) => {
  const path = new URL(request.url ?? '/', 'http://127.0.0.1').pathname;
  if (request.method !== 'GET' || path !== `/fixture/admin-workspace-exports/${exportId}.zip.aesgcm`) {
    response.writeHead(404).end();
    return;
  }
  response.writeHead(200, { 'content-type': 'application/octet-stream', 'content-length': ciphertext.length });
  response.end(ciphertext);
});
let created = false;
let serverStarted = false;
try {
  await new Promise<void>((resolve, reject) => {
    exportServer.once('error', reject);
    exportServer.listen(0, '127.0.0.1', resolve);
  });
  serverStarted = true;
  const address = exportServer.address();
  if (!address || typeof address === 'string') throw Error('Export fixture server did not start.');
  await owner.raw('CREATE DATABASE ??', [name]);
  created = true;
  const db = createDatabase(url.toString());
  try {
    await migrateFreshBaseline(db);
    await applyRuntimeGrants(db);
  } finally {
    await db.destroy();
  }
  const child = spawn('pnpm', ['--filter', '@salesmora/web', 'test:e2e', 'e2e/legal-registration.spec.ts', `--output=${results}`, ...process.argv.slice(2)], {
    cwd: root, stdio: 'inherit',
    env: { ...process.env, TEST_DATABASE_URL: url.toString(), TEST_APP_DATABASE_URL: appURL.toString(),
      SALESMORA_E2E_ORIGIN: 'http://127.0.0.1:3086', SALESMORA_E2E_DIST_DIR: dist,
      EMAIL_PROVIDER: 'disabled-for-rehearsal', ADMIN_EXPORT_MASTER_KEY: exportKey.toString('base64'),
      OBJECT_STORAGE_ENDPOINT: `http://127.0.0.1:${address.port}`, OBJECT_STORAGE_BUCKET: 'fixture',
      OBJECT_STORAGE_REGION: 'us-east-1', OBJECT_STORAGE_ACCESS_KEY_ID: 'fixture', OBJECT_STORAGE_SECRET_ACCESS_KEY: 'fixture',
      OBJECT_STORAGE_URL_STYLE: 'path', SALESMORA_LEGAL_EXPORT_ID: exportId,
      SALESMORA_LEGAL_EXPORT_DEK: encryption.dekEnvelope.toString('base64'),
      SALESMORA_LEGAL_EXPORT_IV: encryption.fileIv.toString('base64'),
      SALESMORA_LEGAL_EXPORT_TAG: encryption.cipher.getAuthTag().toString('base64'),
      SALESMORA_LEGAL_EXPORT_SIZE: String(exportFile.length) },
  });
  const result = await new Promise<number>((resolve, reject) => {
    child.once('error', reject);
    child.once('exit', code => resolve(code ?? 1));
  });
  if (result !== 0) throw Error(`Browser rehearsal failed with exit code ${result}.`);
} finally {
  if (serverStarted) await new Promise<void>((resolve, reject) => exportServer.close(error => error ? reject(error) : resolve()));
  exportKey.fill(0);
  if (created) await owner.raw('DROP DATABASE ??', [name]);
  await owner.destroy();
  if (existsSync(distPath)) await rm(distPath, { recursive: true });
  if (existsSync(resultsPath)) await rm(resultsPath, { recursive: true });
}
