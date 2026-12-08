import type { Knex } from 'knex';
import { z } from 'zod';
import { renderLegalChangeEmail } from './email/legal-change';

const retryWindowMs = 23 * 60 * 60 * 1000;
const leaseMs = 2 * 60 * 1000;
const messageSchema = z.strictObject({ subject: z.string().min(1), text: z.string().min(1), html: z.string().min(1) });
type Message = z.infer<typeof messageSchema>;
type NoticeSender = (message: Message & { to: string; idempotencyKey: string; firstAttemptAt: Date }) => Promise<{ providerMessageId: string }>;
type Result = 'accepted' | 'retryPending' | 'needsAttention' | 'skipped';
type NoticeIssue = 'invalid_email' | 'email_changed' | 'retry_window_expired';
type NoticeOutcome = { result: Exclude<Result, 'needsAttention'> } | { result: 'needsAttention'; issue: NoticeIssue };

interface PendingRecipient {
  changeId: string;
  userId: string;
  deliveryId: string;
  deliveryAttempts: number;
  firstDeliveryAttemptAt: Date | null;
  deliveryEmail: string | null;
  deliveryMessage: unknown;
  email: string;
  termsDocumentId: string;
  privacyDocumentId: string;
  previousTermsDocumentId: string;
  previousPrivacyDocumentId: string;
  effectiveAt: Date;
  mode: 'normal' | 'urgent';
}

async function databaseTime(trx: Knex.Transaction) {
  const { rows: [{ now }] } = await trx.raw<{ rows: { now: Date }[] }>('SELECT clock_timestamp() AS now');
  return now;
}

/** The sender must deduplicate identical requests for at least 24 hours. */
export async function processLegalNoticeDeliveries(
  db: Knex, baseURL: string, send: NoticeSender, limit = 10,
  onAttention?: (event: { deliveryId: string; issue: NoticeIssue }) => void,
) {
  if (!Number.isSafeInteger(limit) || limit < 1 || limit > 100) throw Error('Invalid legal notice batch size');
  const summary = { accepted: 0, retryPending: 0, needsAttention: 0 };
  for (let index = 0; index < limit; index++) {
    const prepared = await db.transaction(async trx => {
      const row = await trx('legalChangeRecipients as r')
        .join('legalDocumentChanges as c', 'c.id', 'r.changeId')
        .join('legalChangePublications as p', 'p.changeId', 'c.id')
        .join('users as u', 'u.id', 'r.userId')
        .where('r.deliveryStatus', 'pending').whereRaw('?? <= clock_timestamp()', ['r.nextDeliveryAt'])
        .where(builder => builder.where('c.status', 'scheduled')
          .orWhere(inner => inner.where('c.status', 'activated').where('c.mode', 'urgent')))
        .select<PendingRecipient[]>(
          'r.changeId', 'r.userId', 'r.deliveryId', 'r.deliveryAttempts', 'r.firstDeliveryAttemptAt',
          'r.deliveryEmail', 'r.deliveryMessage', 'u.email', 'c.termsDocumentId', 'c.privacyDocumentId',
          'c.previousTermsDocumentId', 'c.previousPrivacyDocumentId', 'c.effectiveAt', 'c.mode',
        ).orderBy('r.nextDeliveryAt').orderBy('r.deliveryId').forUpdate('r').skipLocked().first();
      if (!row) return null;
      const now = await databaseTime(trx);
      const update = trx('legalChangeRecipients').where({ changeId: row.changeId, userId: row.userId });
      if (!z.email().safeParse(row.email).success) {
        await update.update({ deliveryStatus: 'needs_attention', deliveryIssue: 'invalid_email' });
        return { result: 'needsAttention' as const, deliveryId: row.deliveryId, issue: 'invalid_email' as const };
      }
      if (row.deliveryEmail && row.deliveryEmail !== row.email) {
        await update.update({ deliveryStatus: 'needs_attention', deliveryIssue: 'email_changed' });
        return { result: 'needsAttention' as const, deliveryId: row.deliveryId, issue: 'email_changed' as const };
      }
      if (row.firstDeliveryAttemptAt && (now.getTime() < row.firstDeliveryAttemptAt.getTime() ||
        now.getTime() - row.firstDeliveryAttemptAt.getTime() >= retryWindowMs)) {
        await update.update({ deliveryStatus: 'needs_attention', deliveryIssue: 'retry_window_expired' });
        return { result: 'needsAttention' as const, deliveryId: row.deliveryId, issue: 'retry_window_expired' as const };
      }
      const message = row.deliveryMessage === null ? renderLegalChangeEmail({
        changeId: row.changeId,
        ...(row.termsDocumentId !== row.previousTermsDocumentId ? { termsDocumentId: row.termsDocumentId } : {}),
        ...(row.privacyDocumentId !== row.previousPrivacyDocumentId ? { privacyDocumentId: row.privacyDocumentId } : {}),
        effectiveAt: row.effectiveAt, mode: row.mode,
      }, baseURL) : messageSchema.parse(row.deliveryMessage);
      const attempt = row.deliveryAttempts + 1;
      await update.update({ deliveryAttempts: attempt, firstDeliveryAttemptAt: row.firstDeliveryAttemptAt ?? now,
        deliveryEmail: row.deliveryEmail ?? row.email, deliveryMessage: JSON.stringify(message),
        nextDeliveryAt: new Date(now.getTime() + leaseMs) });
      return { result: 'prepared' as const, deliveryId: row.deliveryId, attempt };
    });
    if (!prepared) break;
    if (prepared.result === 'needsAttention') {
      summary.needsAttention++;
      onAttention?.({ deliveryId: prepared.deliveryId, issue: prepared.issue });
      continue;
    }
    const outcome = await db.transaction(async (trx): Promise<NoticeOutcome> => {
      const row = await trx('legalChangeRecipients').where({ deliveryId: prepared.deliveryId })
        .forUpdate().first<{
          changeId: string; userId: string; deliveryStatus: string; deliveryAttempts: number;
          firstDeliveryAttemptAt: Date; deliveryEmail: string; deliveryMessage: unknown;
        }>('changeId', 'userId', 'deliveryStatus', 'deliveryAttempts', 'firstDeliveryAttemptAt', 'deliveryEmail', 'deliveryMessage');
      if (!row || row.deliveryStatus !== 'pending' || row.deliveryAttempts !== prepared.attempt) return { result: 'skipped' };
      const { rows: [change] } = await trx.raw<{ rows: { status: string; mode: string }[] }>(
        'SELECT * FROM public.legal_notice_lock_change(?::uuid)', [prepared.deliveryId],
      );
      if (!change || (change.status !== 'scheduled' && !(change.status === 'activated' && change.mode === 'urgent'))) return { result: 'skipped' };
      const { rows: [user] } = await trx.raw<{ rows: { email: string }[] }>(
        'SELECT * FROM public.legal_notice_lock_user(?::uuid)', [prepared.deliveryId],
      );
      if (!user || user.email !== row.deliveryEmail) {
        await trx('legalChangeRecipients').where({ deliveryId: prepared.deliveryId })
          .update({ deliveryStatus: 'needs_attention', deliveryIssue: 'email_changed' });
        return { result: 'needsAttention', issue: 'email_changed' };
      }
      const now = await databaseTime(trx);
      if (now.getTime() < row.firstDeliveryAttemptAt.getTime() || now.getTime() - row.firstDeliveryAttemptAt.getTime() >= retryWindowMs) {
        await trx('legalChangeRecipients').where({ deliveryId: prepared.deliveryId })
          .update({ deliveryStatus: 'needs_attention', deliveryIssue: 'retry_window_expired' });
        return { result: 'needsAttention', issue: 'retry_window_expired' };
      }
      const message = messageSchema.parse(row.deliveryMessage);
      let receipt: { providerMessageId: string } | undefined;
      try {
        receipt = await send({ ...message, to: row.deliveryEmail, idempotencyKey: `legal-change-${prepared.deliveryId}`,
          firstAttemptAt: row.firstDeliveryAttemptAt });
        if (!receipt || typeof receipt.providerMessageId !== 'string' || receipt.providerMessageId.length < 1 || receipt.providerMessageId.length > 500) {
          throw Error('Invalid provider receipt');
        }
      } catch {
        const failedAt = await databaseTime(trx);
        const expired = failedAt.getTime() < row.firstDeliveryAttemptAt.getTime() ||
          failedAt.getTime() - row.firstDeliveryAttemptAt.getTime() >= retryWindowMs;
        await trx('legalChangeRecipients').where({ deliveryId: prepared.deliveryId }).update(expired
          ? { deliveryStatus: 'needs_attention', deliveryIssue: 'retry_window_expired' }
          : { nextDeliveryAt: new Date(failedAt.getTime() + Math.min(60_000 * 2 ** Math.min(row.deliveryAttempts - 1, 8), 6 * 60 * 60 * 1000)) });
        return expired ? { result: 'needsAttention', issue: 'retry_window_expired' } : { result: 'retryPending' };
      }
      await trx('legalChangeRecipients').where({ deliveryId: prepared.deliveryId }).update({
        deliveryStatus: 'accepted', providerAcceptedAt: trx.raw('clock_timestamp()'), providerMessageId: receipt.providerMessageId,
      });
      return { result: 'accepted' };
    });
    if (outcome.result !== 'skipped') summary[outcome.result]++;
    if (outcome.result === 'needsAttention') onAttention?.({ deliveryId: prepared.deliveryId, issue: outcome.issue });
  }
  return summary;
}
