import type { Knex } from '@salesmora/data';
import { mailchimpEnrollmentConfig, mailchimpEnrollments, processMailchimpEnrollment } from '@salesmora/data/integrations/mailchimp-enrollments';

export async function startMailchimpEnrollments(db: Knex) {
  if (process.env.MAILCHIMP_ENROLLMENT_ENABLED !== 'true') return undefined;
  const config = mailchimpEnrollmentConfig(process.env);
  if (!config) throw new Error('Mailchimp enrollment requires Mailchimp connection settings.');
  if (!await db.schema.hasTable(mailchimpEnrollments)) throw new Error('Apply Mailchimp enrollment migrations before starting the worker.');
  let running: Promise<void> | undefined;
  const tick = () => {
    if (running) return;
    running = processMailchimpEnrollment(db, config)
      .catch(() => console.error(JSON.stringify({ event: 'worker.mailchimp_enrollment_failed' })))
      .finally(() => { running = undefined; });
  };
  const timer = setInterval(tick, 1_000);
  tick();
  return async () => { clearInterval(timer); await running; };
}
