import type { Knex } from '@salesmora/data/database';
import { assertLegalNoticeDeliveryConfigured } from '@salesmora/data/email/transport';

export async function startLegalChangeActivation(db: Knex) {
  const enabled = process.env.LEGAL_ACTIVATION_ENABLED;
  if (enabled === undefined || enabled === 'false') {
    console.log(JSON.stringify({ event: 'worker.legal_activation_disabled' }));
    return async () => {};
  }
  if (enabled !== 'true') throw Error('Invalid legal activation configuration.');
  const origin = assertLegalNoticeDeliveryConfigured(process.env.ADMIN_LEGAL_PUBLIC_ORIGIN ?? '');
  const { rows: [{ ready }] } = await db.raw<{ rows: { ready: boolean }[] }>(`
    SELECT CASE WHEN to_regprocedure('public.activate_due_legal_change(text)') IS NOT NULL
      THEN has_function_privilege(current_user, 'public.activate_due_legal_change(text)', 'EXECUTE')
      ELSE false END AS ready
  `);
  if (!ready) throw Error('Apply legal activation worker migrations and grants before enabling activation.');
  let stopped = false;
  let running: Promise<void> | undefined;
  function tick() {
    if (stopped || running) return;
    running = db.raw<{ rows: { changeId: string | null }[] }>(
      'SELECT public.activate_due_legal_change(?) AS "changeId"', [origin],
    ).then(({ rows: [result] }) => {
      if (result.changeId) console.log(JSON.stringify({ event: 'worker.legal_change_activated', changeId: result.changeId }));
    }).catch(() => {
      console.error(JSON.stringify({ event: 'worker.legal_activation_error' }));
    }).finally(() => { running = undefined; });
  }
  const timer = setInterval(tick, 60_000);
  console.log(JSON.stringify({ event: 'worker.legal_activation_started', intervalMs: 60_000 }));
  tick();
  return async () => { stopped = true; clearInterval(timer); await running; };
}
