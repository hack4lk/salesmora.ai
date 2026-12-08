import type { Knex } from 'knex';
import { z } from 'zod';

const publicChangeSchema = z.strictObject({
  id: z.uuid(),
  termsDocumentId: z.uuid(),
  privacyDocumentId: z.uuid(),
  termsChanged: z.boolean(),
  privacyChanged: z.boolean(),
  announcedAt: z.date(),
  effectiveAt: z.date(),
  mode: z.enum(['normal', 'urgent']),
  status: z.enum(['scheduled', 'cancelled', 'activated']),
}).refine(change => change.termsChanged || change.privacyChanged, 'A published change must update at least one document');

export async function readPublicLegalChange(db: Knex, id: string | null = null) {
  if (id !== null && !z.uuid().safeParse(id).success) return null;
  const { rows } = await db.raw<{ rows: unknown[] }>('SELECT * FROM public.legal_public_change(?::uuid)', [id]);
  if (rows.length > 1) throw Error('Multiple public legal changes returned');
  return rows.length ? publicChangeSchema.parse(rows[0]) : null;
}
