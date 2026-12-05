import { z } from 'zod';
import { invoiceIssuanceReviewQuerySchema } from './invoice-issuance';

export const quickBooksSettingsCommandSchema = z.discriminatedUnion('type', [
  z.object({ type: z.enum(['enable', 'save']), values: z.object({ invoiceImportConfirmed: z.literal(true) }).strict() }).strict(),
  z.object({ type: z.literal('disable') }).strict(),
]);

export const quickBooksInvoiceExportQuerySchema = invoiceIssuanceReviewQuerySchema.extend({
  snapshotHash: z.string().regex(/^[a-f0-9]{64}$/),
}).strict();

export const quickBooksInvoiceExportCommandSchema = quickBooksInvoiceExportQuerySchema.extend({
  allowRepeat: z.boolean(),
}).strict();

export const quickBooksInvoiceExportPreviewSchema = z.object({
  generatedBefore: z.boolean(),
}).strict();
