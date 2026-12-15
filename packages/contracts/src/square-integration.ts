import { z } from 'zod';

export const squareResourceId = z.string().regex(/^[A-Za-z0-9_-]{1,128}$/);
const location = z.object({ destinationId: squareResourceId }).strict();

export const squareSettingsCommand = z.discriminatedUnion('type', [
  z.object({ type: z.literal('disconnect') }).strict(),
  z.object({ type: z.literal('test'), values: location }).strict(),
  z.object({ type: z.literal('save'), values: location }).strict(),
]);

function squareInvoiceUrl(value: string, hosts: readonly string[]) {
  if (!URL.canParse(value)) return false;
  const url = new URL(value);
  return url.protocol === 'https:' && !url.username && !url.password && !url.port &&
    hosts.includes(url.hostname) &&
    /^\/pay-invoice\/[^/]+$/.test(url.pathname);
}

export const squareSandboxPaymentUrl = z.url().max(2048).refine(value =>
  squareInvoiceUrl(value, ['squareupsandbox.com', 'app.squareupsandbox.com']));
export const squareProductionPaymentUrl = z.url().max(2048).refine(value =>
  squareInvoiceUrl(value, ['squareup.com', 'app.squareup.com']));
export const squarePaymentUrl = z.union([squareSandboxPaymentUrl, squareProductionPaymentUrl]);
