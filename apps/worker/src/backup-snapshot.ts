import type { Knex } from '@salesmora/data';

export interface BackupFileObject {
  key: string;
  encryptedDekB64: string;
  kind: 'original' | 'thumbnail' | 'heic-original';
}

interface FileRow {
  id: string;
  storageKey: string;
  encryptedDekB64: string;
  thumbnailStorageKey: string | null;
  thumbnailEncryptedDekB64: string | null;
  heicOriginalStorageKey: string | null;
  heicOriginalEncryptedDekB64: string | null;
}

function object(
  kind: BackupFileObject['kind'],
  key: string | null,
  encryptedDekB64: string | null,
): BackupFileObject | undefined {
  if (key === null && encryptedDekB64 === null) return undefined;
  if (!key || !encryptedDekB64) throw new Error(`Incomplete ${kind} file metadata in backup snapshot`);
  return { kind, key, encryptedDekB64 };
}

async function* fileObjects(trx: Knex.Transaction): AsyncGenerator<BackupFileObject> {
  let afterId: string | undefined;
  for (;;) {
    const query = trx<FileRow>('files')
      .whereNull('deletedAt')
      .orderBy('id')
      .limit(200)
      .select(
        'id', 'storageKey', 'encryptedDekB64',
        'thumbnailStorageKey', 'thumbnailEncryptedDekB64',
        'heicOriginalStorageKey', 'heicOriginalEncryptedDekB64',
      );
    if (afterId) query.where('id', '>', afterId);
    const rows = await query;
    if (!rows.length) return;

    for (const row of rows) {
      const original = object('original', row.storageKey, row.encryptedDekB64);
      if (!original) throw new Error('Missing original file metadata in backup snapshot');
      yield original;
      const thumbnail = object('thumbnail', row.thumbnailStorageKey, row.thumbnailEncryptedDekB64);
      if (thumbnail) yield thumbnail;
      const heicOriginal = object('heic-original', row.heicOriginalStorageKey, row.heicOriginalEncryptedDekB64);
      if (heicOriginal) yield heicOriginal;
    }
    afterId = rows[rows.length - 1].id;
  }
}

export async function withBackupSnapshot<T>(
  db: Knex,
  consume: (snapshotId: string, objects: AsyncIterable<BackupFileObject>) => Promise<T>,
): Promise<T> {
  return db.transaction(async trx => {
    await trx.raw('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY');
    const result = await trx.raw<{ rows: { snapshot: string }[] }>(
      'SELECT pg_export_snapshot() AS snapshot',
    );
    const snapshotId = result.rows[0]?.snapshot;
    if (!snapshotId) throw new Error('PostgreSQL did not export a backup snapshot');
    return consume(snapshotId, fileObjects(trx));
  });
}
