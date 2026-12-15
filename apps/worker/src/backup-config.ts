import { timingSafeEqual } from 'node:crypto';

interface StorageConfiguration {
  endpoint: string;
  bucket: string;
  region: string;
  accessKeyId: string;
  secretAccessKey: string;
  forcePathStyle: boolean;
}

export interface BackupConfiguration {
  environment: 'local-test' | 'production';
  databaseUrl: string;
  source: StorageConfiguration;
  destination: StorageConfiguration;
  backupKey: Buffer;
  backupKeyId: string;
  fileMasterKey: Buffer;
  heartbeatUrl: string;
}

function required(env: NodeJS.ProcessEnv, name: string): string {
  const value = env[name];
  if (!value) throw new Error(`${name} is required`);
  return value;
}

function key(env: NodeJS.ProcessEnv, name: string): Buffer {
  const value = required(env, name);
  const bytes = Buffer.from(value, 'base64');
  if (bytes.length !== 32 || bytes.toString('base64') !== value) {
    throw new Error(`${name} must be canonical base64 for 32 bytes`);
  }
  return bytes;
}

function endpoint(value: string, environment: BackupConfiguration['environment']): string {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new Error('Invalid backup storage endpoint');
  }
  if (
    url.username || url.password || url.search || url.hash ||
    (environment === 'production' && url.protocol !== 'https:') ||
    (environment === 'local-test' && (
      url.protocol !== 'http:' || !['localhost', '127.0.0.1'].includes(url.hostname) || url.port !== '59000'
    ))
  ) throw new Error('Invalid backup storage endpoint');
  return url.href.replace(/\/$/, '');
}

export function backupConfiguration(env: NodeJS.ProcessEnv): BackupConfiguration {
  const environment = required(env, 'BACKUP_ENVIRONMENT');
  if (environment !== 'production' && environment !== 'local-test') throw new Error('Invalid backup environment');
  const databaseUrl = required(env, 'BACKUP_DATABASE_URL');
  let database: URL;
  try {
    database = new URL(databaseUrl);
  } catch {
    throw new Error('Invalid backup database connection');
  }
  if (
    !['postgres:', 'postgresql:'].includes(database.protocol) ||
    !database.hostname || !database.username || !database.password || database.pathname.length < 2 ||
    (environment === 'production' && (
      !database.hostname.endsWith('.railway.internal') ||
      database.pathname.endsWith('_test')
    )) ||
    (environment === 'local-test' && (
      !['localhost', '127.0.0.1'].includes(database.hostname) || !database.pathname.endsWith('_test')
    ))
  ) throw new Error('Invalid backup database connection');

  const source: StorageConfiguration = {
    endpoint: endpoint(required(env, 'OBJECT_STORAGE_ENDPOINT'), environment),
    bucket: required(env, 'OBJECT_STORAGE_BUCKET'),
    region: required(env, 'OBJECT_STORAGE_REGION'),
    accessKeyId: required(env, 'OBJECT_STORAGE_ACCESS_KEY_ID'),
    secretAccessKey: required(env, 'OBJECT_STORAGE_SECRET_ACCESS_KEY'),
    forcePathStyle: required(env, 'OBJECT_STORAGE_URL_STYLE') === 'path',
  };
  if (!['path', 'virtual'].includes(required(env, 'OBJECT_STORAGE_URL_STYLE'))) {
    throw new Error('Invalid OBJECT_STORAGE_URL_STYLE');
  }
  const destination: StorageConfiguration = {
    endpoint: endpoint(required(env, 'BACKUP_R2_ENDPOINT'), environment),
    bucket: required(env, 'BACKUP_R2_BUCKET'),
    region: 'auto',
    accessKeyId: required(env, 'BACKUP_R2_ACCESS_KEY_ID'),
    secretAccessKey: required(env, 'BACKUP_R2_SECRET_ACCESS_KEY'),
    forcePathStyle: true,
  };
  if (
    environment === 'production' &&
    !/^[0-9a-f]{32}(?:\.(?:us|eu|fedramp))?\.r2\.cloudflarestorage\.com$/i.test(new URL(destination.endpoint).hostname)
  ) throw new Error('Production backup destination must be Cloudflare R2');
  if (
    source.bucket === destination.bucket ||
    (environment === 'local-test' && (
      !source.bucket.startsWith('backup-test-') || !destination.bucket.startsWith('backup-test-')
    ))
  ) throw new Error('Backup source and destination must be separate buckets');

  const backupKey = key(env, 'BACKUP_MASTER_KEY');
  const fileMasterKey = key(env, 'FILE_MASTER_KEY');
  if (timingSafeEqual(backupKey, fileMasterKey)) throw new Error('Backup and file master keys must be distinct');
  const backupKeyId = required(env, 'BACKUP_KEY_ID');
  if (!/^[a-z0-9._-]{1,64}$/i.test(backupKeyId)) throw new Error('Invalid backup key identifier');

  return {
    environment, databaseUrl, source, destination, backupKey, fileMasterKey, backupKeyId,
    heartbeatUrl: required(env, 'BACKUP_HEARTBEAT_URL'),
  };
}
