import type { Knex } from '@salesmora/data';
import { squareCheckoutEnabled, squareEstimateDepositEnabled, squareConfig } from '@salesmora/data/integrations/square';
import { squareCheckouts, squareEstimateCheckouts } from '@salesmora/data/integrations/square-checkout-store';
import { processSquareInvoiceCheckout, processSquareEstimateCheckout } from '@salesmora/data/integrations/square-invoice-checkout';

export async function startSquareInvoiceCheckout(db: Knex) {
  if (!squareCheckoutEnabled(process.env)) return undefined;
  const config = squareConfig(process.env)!;
  if (!await db.schema.hasTable(squareCheckouts)) throw new Error('Apply Square checkout migrations before starting the worker.');
  const estimateDeposits = squareEstimateDepositEnabled(process.env);
  if (estimateDeposits && !await db.schema.hasTable(squareEstimateCheckouts)) throw new Error('Apply Square estimate deposit migrations before starting the worker.');
  let running: Promise<void> | undefined;
  const tick = () => {
    if (running) return;
    running = (async () => {
      await processSquareInvoiceCheckout(db, config);
      if (estimateDeposits) await processSquareEstimateCheckout(db, config);
    })()
      .catch(() => console.error(JSON.stringify({ event: 'worker.square_checkout_failed' })))
      .finally(() => { running = undefined; });
  };
  const timer = setInterval(tick, 1000);
  tick();
  return async () => { clearInterval(timer); await running; };
}
