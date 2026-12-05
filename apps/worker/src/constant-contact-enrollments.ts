import type { Knex } from '@salesmora/data';
import { constantContactEnrollmentConfig, constantContactEnrollments, processConstantContactEnrollment } from '@salesmora/data/integrations/constant-contact-enrollments';

export async function startConstantContactEnrollments(db: Knex) {
  if (process.env.CONSTANT_CONTACT_ENROLLMENT_ENABLED !== 'true') return undefined;
  const config = constantContactEnrollmentConfig(process.env);
  if (!config) throw new Error('Constant Contact enrollment requires Constant Contact connection settings.');
  if (!await db.schema.hasTable(constantContactEnrollments)) throw new Error('Apply Constant Contact enrollment migrations before starting the worker.');
  let running: Promise<void> | undefined;
  const tick = () => {
    if (running) return;
    running = processConstantContactEnrollment(db, config)
      .catch(() => console.error(JSON.stringify({ event: 'worker.constant_contact_enrollment_failed' })))
      .finally(() => { running = undefined; });
  };
  const timer = setInterval(tick, 1_000);
  tick();
  return async () => { clearInterval(timer); await running; };
}
