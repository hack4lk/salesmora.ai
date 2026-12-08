import type { Knex } from '@salesmora/data/database';
import { processLegalNoticeDeliveries } from '@salesmora/data/legal-notice-delivery';
import { assertLegalNoticeDeliveryConfigured, sendLegalNoticeEmail } from '@salesmora/data/email/transport';

export async function startLegalNoticeEmails(db: Knex) {
  const enabled = process.env.LEGAL_NOTICE_DELIVERY_ENABLED;
  if (enabled === undefined || enabled === 'false') {
    console.log(JSON.stringify({ event: 'worker.legal_notice_delivery_disabled' }));
    return async () => {};
  }
  if (enabled !== 'true') throw Error('Invalid legal notice delivery configuration.');
  const origin = assertLegalNoticeDeliveryConfigured(process.env.ADMIN_LEGAL_PUBLIC_ORIGIN ?? '');
  const { rows: [{ ready }] } = await db.raw<{ rows: { ready: boolean }[] }>(`
    SELECT CASE WHEN to_regprocedure('public.legal_notice_lock_change(uuid)') IS NOT NULL
      AND to_regprocedure('public.legal_notice_lock_user(uuid)') IS NOT NULL
      AND EXISTS (SELECT 1 FROM pg_attribute
        WHERE attrelid = to_regclass('public."legalChangeRecipients"') AND attname = 'deliveryStatus' AND NOT attisdropped)
      THEN has_function_privilege(current_user, 'public.legal_notice_lock_change(uuid)', 'EXECUTE')
        AND has_function_privilege(current_user, 'public.legal_notice_lock_user(uuid)', 'EXECUTE')
        AND has_column_privilege(current_user, 'public."legalChangeRecipients"', 'deliveryStatus', 'UPDATE')
      ELSE false END AS ready
  `);
  if (!ready) throw Error('Apply legal notice worker migrations and grants before enabling delivery.');
  let stopped = false;
  let running: Promise<void> | undefined;
  function tick() {
    if (stopped || running) return;
    running = processLegalNoticeDeliveries(db, origin, message => sendLegalNoticeEmail(message, origin), 10, event => {
      console.error(JSON.stringify({ event: 'worker.legal_notice_needs_attention', ...event }));
    })
      .then(result => {
        if (result.accepted || result.retryPending || result.needsAttention) {
          console.log(JSON.stringify({ event: 'worker.legal_notice_delivery_status', ...result }));
        }
      }).catch(() => {
        console.error(JSON.stringify({ event: 'worker.legal_notice_delivery_error' }));
      }).finally(() => { running = undefined; });
  }
  const timer = setInterval(tick, 5000);
  console.log(JSON.stringify({ event: 'worker.legal_notice_delivery_started', intervalMs: 5000 }));
  tick();
  return async () => { stopped = true; clearInterval(timer); await running; };
}
