import { randomUUID } from 'node:crypto';
import type { Knex } from 'knex';
import { z } from 'zod';

const correctionSchema = z.strictObject({
  changeId: z.uuid(), userId: z.string().trim().min(1), actorId: z.string().trim().min(1).max(200),
  reason: z.string().trim().min(1).max(2000),
});

/** Schema-owner foundation only; staff authorization, step-up and audit are required before exposure. */
export async function retryLegalNoticeAfterCorrection(db: Knex, input: z.input<typeof correctionSchema>) {
  const correction = correctionSchema.parse(input);
  return db.transaction(async trx => {
    const row = await trx('legalChangeRecipients').where({ changeId: correction.changeId, userId: correction.userId })
      .forUpdate().first<{
        deliveryId: string; deliveryStatus: string; deliveryIssue: string | null; deliveryEmail: string | null;
        deliveryMessage: unknown; firstDeliveryAttemptAt: Date | null; deliveryAttempts: number;
      }>();
    if (!row || row.deliveryStatus !== 'needs_attention' || !row.deliveryIssue) throw Error('The notice does not require correction');
    const change = await trx('legalDocumentChanges').where({ id: correction.changeId }).forShare()
      .first<{ status: string; mode: string }>('status', 'mode');
    if (!change || (change.status !== 'scheduled' && !(change.status === 'activated' && change.mode === 'urgent'))) {
      throw Error('The legal change no longer accepts notice corrections');
    }
    const user = await trx('users').where({ id: correction.userId }).forShare().first<{ email: string }>('email');
    if (!user || !z.email().safeParse(user.email).success) throw Error('The account needs a valid email address before retrying');
    await trx('legalNoticeCorrections').insert({
      id: randomUUID(), changeId: correction.changeId, userId: correction.userId,
      previousDeliveryId: row.deliveryId, previousIssue: row.deliveryIssue, previousEmail: row.deliveryEmail,
      previousMessage: row.deliveryMessage === null ? null : JSON.stringify(row.deliveryMessage),
      firstAttemptAt: row.firstDeliveryAttemptAt, attempts: row.deliveryAttempts,
      actorId: correction.actorId, reason: correction.reason,
    });
    await trx('legalChangeRecipients').where({ changeId: correction.changeId, userId: correction.userId }).update({
      deliveryId: randomUUID(), deliveryStatus: 'pending', deliveryIssue: null, deliveryAttempts: 0,
      firstDeliveryAttemptAt: null, deliveryEmail: null, deliveryMessage: null,
      nextDeliveryAt: trx.raw('clock_timestamp()'),
    });
  });
}
