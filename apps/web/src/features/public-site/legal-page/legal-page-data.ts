import type { Knex } from '@salesmora/data/database';
import { readCurrentLegalDocuments } from '@salesmora/data/legal-gate';
import { readPublicLegalChange } from '@salesmora/data/legal-publication';

export async function readPublicLegalPage(db: Knex) {
  return db.transaction(async trx => {
    await trx.raw('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY');
    const current = await readCurrentLegalDocuments(trx);
    const upcoming = await readPublicLegalChange(trx);
    if (!current && upcoming) throw Error('A published change requires current legal documents');
    return { current, upcoming };
  });
}
