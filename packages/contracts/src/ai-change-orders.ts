import { z } from 'zod';
import { aiEstimateLookupSchema } from './ai-estimates';
import { aiInvoiceLookupSchema } from './ai-invoices';
import { estimateChangeOrderDraftSchema, estimateChangeOrderLineSchema } from './estimate-change-order';

export const aiChangeOrderEstimateInput = aiEstimateLookupSchema.extend({ revision: z.int().positive().max(2147483647) });
export const aiChangeOrderInput = aiChangeOrderEstimateInput.extend({ orderId: z.uuid() });
const draft = estimateChangeOrderDraftSchema.omit({ internalNotes: true }).extend({
  lines: estimateChangeOrderDraftSchema.shape.lines.describe(
    'Use add, remove or replace. Use a new UUID for each new change line, and an exact agreed item ID for remove and replace. Prices are USD decimal strings.',
  ),
});
export const aiChangeOrderCreateInput = aiChangeOrderEstimateInput.extend({
  submissionId: z.uuid(),
  draft: draft.extend({
    title: draft.shape.title.min(1), reason: draft.shape.reason.min(1), scope: draft.shape.scope.min(1),
    validUntil: draft.shape.validUntil.default(''),
    lines: draft.shape.lines.min(1),
  }),
});
export const aiChangeOrderUpdateInput = aiChangeOrderInput.extend({
  expectedVersion: z.int().positive(),
  submissionId: z.uuid(),
  fields: draft.partial().extend({
    lines: z.array(estimateChangeOrderLineSchema).max(100)
      .describe('When supplied, replaces all change lines. Preserve existing line IDs for unchanged lines.').optional(),
  }).refine(fields => Object.keys(fields).length > 0),
});
export const aiChangeOrderHandoffInput = aiChangeOrderInput.extend({
  action: z.enum(['publish', 'email', 'record_decision', 'correct_decision', 'withdraw']),
});
export const aiInvoiceChangeOrderInput = z.strictObject({
  invoice: z.discriminatedUnion('kind', [
    aiInvoiceLookupSchema.extend({ kind: z.literal('issued') }),
    z.strictObject({ kind: z.literal('draft'), invoiceId: z.uuid() }),
  ]),
});
