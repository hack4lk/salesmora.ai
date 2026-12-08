import { z } from 'zod';
import type { Knex } from 'knex';

function publicOrigin(value: string) {
  const url = new URL(value);
  const local = ['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname);
  if (url.username || url.password || url.pathname !== '/' || url.search || url.hash ||
    (url.protocol !== 'https:' && !(url.protocol === 'http:' && local))) throw Error('Invalid public verification origin');
  return url.origin;
}

/**
 * Schema-owner foundation only. Call only after a trusted verifier actually checks
 * the published notice and every changed document at the intended public origin.
 */
export async function recordLegalPublicationConfirmation(db: Knex, changeId: string, origin: string) {
  const id = z.uuid().parse(changeId);
  const site = publicOrigin(origin);
  return db.transaction(async trx => {
    const change = await trx('legalDocumentChanges as c')
      .join('legalChangePublications as p', 'p.changeId', 'c.id')
      .where('c.id', id).where('c.status', 'scheduled')
      .forShare('c').first<{ id: string }>('c.id');
    if (!change) throw Error('The published legal change is not scheduled');
    await trx('legalPublicationConfirmations').insert({
      changeId: id, origin: site, confirmedAt: trx.raw('clock_timestamp()'),
    }).onConflict(['changeId', 'origin']).ignore();
  });
}

/** Schema-owner foundation only; do not activate changes before the full release is approved. */
export async function activateLegalChange(db: Knex, changeId: string, origin: string) {
  const id = z.uuid().parse(changeId);
  const site = publicOrigin(origin);
  return db.transaction(async trx => {
    const settings = await trx('legalGateSettings').where({ id: 1 }).forUpdate()
      .first<{ enabled: boolean; termsDocumentId: string | null; privacyDocumentId: string | null }>();
    const change = await trx('legalDocumentChanges').where({ id }).forUpdate()
      .first<{
        status: string; mode: 'normal' | 'urgent'; termsDocumentId: string; privacyDocumentId: string;
        previousTermsDocumentId: string; previousPrivacyDocumentId: string;
      }>();
    if (!settings?.enabled || !change || change.status !== 'scheduled' ||
      settings.termsDocumentId !== change.previousTermsDocumentId ||
      settings.privacyDocumentId !== change.previousPrivacyDocumentId) {
      throw Error('The legal change or current documents are no longer eligible for activation');
    }
    const { rows: [{ eligible }] } = await trx.raw<{ rows: { eligible: boolean }[] }>(`
      SELECT c."effectiveAt" <= clock_timestamp()
        AND EXISTS (SELECT 1 FROM public."legalChangePublications" p WHERE p."changeId" = c.id)
        AND (
          c.mode = 'urgent'
          OR (
            EXISTS (SELECT 1 FROM public."legalPublicationConfirmations" v
              WHERE v."changeId" = c.id AND v.origin = ? AND v."confirmedAt" <= clock_timestamp() - interval '720 hours')
            AND NOT EXISTS (
              SELECT 1 FROM public."legalChangeRecipients" r WHERE r."changeId" = c.id
                AND (r."deliveryStatus" <> 'accepted'
                  OR r."providerAcceptedAt" > clock_timestamp() - interval '720 hours')
            )
          )
        ) AS eligible FROM public."legalDocumentChanges" c WHERE c.id = ?
    `, [site, id]);
    if (!eligible) throw Error('Legal change activation is held pending notice safeguards');
    await trx('legalGateSettings').where({ id: 1 }).update({
      termsDocumentId: change.termsDocumentId, privacyDocumentId: change.privacyDocumentId,
    });
    await trx('legalDocumentChanges').where({ id }).update({ status: 'activated' });
  });
}
