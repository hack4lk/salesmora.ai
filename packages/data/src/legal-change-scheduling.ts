import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import type { Knex } from 'knex';
import { registrationDocumentsSchema } from '@salesmora/contracts';

const scheduleInput = registrationDocumentsSchema.extend({
  effectiveAt: z.date(),
  mode: z.enum(['normal', 'urgent']),
  urgentBasis: z.enum(['legal', 'security']).optional(),
  reason: z.string().trim().min(1).max(2000),
  approvedBy: z.string().trim().min(1).max(200),
  expectedCurrent: registrationDocumentsSchema,
});

/** Schema-owner foundation only; do not expose until authorization, verified publication, delivery and activation are integrated. */
export async function scheduleLegalChange(db: Knex, input: z.input<typeof scheduleInput>) {
  const change = scheduleInput.parse(input);
  if ((change.mode === 'urgent') !== !!change.urgentBasis) {
    throw Error('Urgent changes require a legal or security basis');
  }
  return db.transaction(async trx => {
    const settings = await trx('legalGateSettings').where({ id: 1 }).forUpdate()
      .first<{ enabled: boolean; termsDocumentId: string | null; privacyDocumentId: string | null }>();
    if (!settings?.enabled || !settings.termsDocumentId || !settings.privacyDocumentId) {
      throw Error('Current legal documents must be active before scheduling a change');
    }
    if (settings.termsDocumentId !== change.expectedCurrent.termsDocumentId ||
      settings.privacyDocumentId !== change.expectedCurrent.privacyDocumentId) {
      throw Error('Current legal documents changed; review them before scheduling');
    }
    if (settings.termsDocumentId === change.termsDocumentId && settings.privacyDocumentId === change.privacyDocumentId) {
      throw Error('A legal change must update at least one document');
    }
    const { rows: [{ now }] } = await trx.raw<{ rows: { now: Date }[] }>('SELECT clock_timestamp() AS now');
    if (change.effectiveAt.getTime() <= now.getTime() ||
      (change.mode === 'normal' && change.effectiveAt.getTime() - now.getTime() < 30 * 24 * 60 * 60 * 1000)) {
      throw Error('The effective time does not satisfy the legal notice period');
    }
    const id = randomUUID();
    const { expectedCurrent, ...scheduled } = change;
    await trx('legalDocumentChanges').insert({ id, ...scheduled, announcedAt: now,
      previousTermsDocumentId: expectedCurrent.termsDocumentId, previousPrivacyDocumentId: expectedCurrent.privacyDocumentId });
    await trx.raw(`INSERT INTO "legalChangeRecipients" ("changeId", "userId") SELECT ?, id FROM users`, [id]);
    await trx('legalChangePublications').insert({ changeId: id });
    return { id, announcedAt: now };
  });
}
