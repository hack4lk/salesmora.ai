import type { Knex } from '@salesmora/data';
import { slackDeliveryConfig } from '@salesmora/data/integrations/slack';
import { processSlackDelivery, slackConnections, slackDeliveries } from '@salesmora/data/integrations/slack-deliveries';

export async function startSlackDeliveries(db: Knex) {
  if (process.env.SLACK_INTEGRATION_ENABLED !== 'true') return undefined;
  const config = slackDeliveryConfig(process.env);
  if (!config) throw new Error('Slack delivery needs a valid HTTPS app origin and encryption key.');
  for (const table of [slackConnections, slackDeliveries]) {
    if (!await db.schema.hasTable(table)) throw new Error('Apply Slack integration migrations before starting the worker.');
  }
  let running: Promise<void> | undefined;
  const tick = () => {
    if (running) return;
    running = processSlackDelivery(db, config)
      .catch(() => console.error(JSON.stringify({ event: 'worker.slack_delivery_failed' })))
      .finally(() => { running = undefined; });
  };
  const timer = setInterval(tick, 1_000);
  tick();
  console.log(JSON.stringify({ event: 'worker.slack_delivery_started' }));
  return async () => { clearInterval(timer); await running; };
}
