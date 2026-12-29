import { z } from 'zod';
import { createEstimateDraftSchema, estimateDraftValuesSchema, estimateStatusSchema, updateEstimateDraftSchema } from './estimate';
import { estimateArchiveCommandSchema } from './estimate-lifecycle';
import { reviseEstimateSchema } from './estimate-revision';

export const aiEstimateLookupSchema = z.strictObject({
  estimateNumber: z.string().trim().regex(/^[Ee][Ss][Tt]-\d{1,10}$/)
    .refine(value => {
      const number = Number(value.slice(4));
      return number > 0 && number <= 2147483647;
    })
    .describe('Exact SalesMora estimate number, such as EST-0042'),
});
export type AIEstimateLookup = z.infer<typeof aiEstimateLookupSchema>;

const scope = z.enum(['workspace', 'assigned_job']);
export const aiEstimateDraftGrantsSchema = z.strictObject({
  'estimates.draft.detail': scope.optional(),
  'estimates.create': scope.optional(),
  'estimates.update': scope.optional(),
  'estimates.revision.draft': scope.optional(),
  'estimates.revision.detail': scope.optional(),
  'estimates.revision.update': scope.optional(),
  'estimates.search': scope.optional(),
  'estimates.history': scope.optional(),
  'estimates.archive': scope.optional(),
  'estimates.action.handoff': scope.optional(),
  'estimates.changeOrders.detail': scope.optional(),
  'estimates.changeOrders.create': scope.optional(),
  'estimates.changeOrders.update': scope.optional(),
  'estimates.changeOrders.handoff': scope.optional(),
});
export type AIEstimateDraftGrants = z.infer<typeof aiEstimateDraftGrantsSchema>;

const { details, items, totals, terms, scope: draftScope } = estimateDraftValuesSchema.shape;
export const aiManualDraftItemsSchema = items.element.omit({ catalog: true }).extend({
  unitPrice: items.element.shape.unitPrice.describe('Unit price in USD as a decimal string, such as 125.00'),
  included: items.element.shape.included.describe('True for a zero-price included line. False for a priced line.'),
}).array().max(100);

const draftFields = z.strictObject({
  details: details.omit({ ownerId: true }).partial().optional(),
  items: aiManualDraftItemsSchema.optional(),
  totals: totals.partial().optional(),
  terms: terms.omit({ deposit: true }).partial().optional(),
  scope: draftScope.optional(),
});
export type AIEstimateDraftFields = z.infer<typeof draftFields>;
const estimateRevisionLookup = aiEstimateLookupSchema.extend({
  revision: z.number().int().min(1).max(2147483647),
});
const updateDraft = updateEstimateDraftSchema.pick({ estimateId: true, expectedVersion: true }).extend({
  submissionId: createEstimateDraftSchema.shape.submissionId,
  fields: draftFields.refine((fields) => fields.items !== undefined || fields.scope !== undefined ||
    [fields.details, fields.totals, fields.terms].some((section) => section && Object.keys(section).length > 0)),
});

export const aiEstimateDraftInputs = {
  review_estimate_action: estimateRevisionLookup.extend({
    action: z.enum(['share', 'publish', 'resend', 'record_decision', 'correct_decision', 'void']),
  }),
  search_estimates: z.strictObject({
    search: z.string().trim().min(2).max(120),
    status: estimateStatusSchema.optional(),
  }),
  list_estimate_revisions: aiEstimateLookupSchema.extend({
    beforeRevision: z.int().positive().max(2147483647).optional(),
  }),
  prepare_estimate_archive: estimateRevisionLookup.extend({
    action: estimateArchiveCommandSchema.shape.mode,
  }),
  confirm_estimate_archive: estimateArchiveCommandSchema.pick({ estimateId: true, expectedVersion: true }).extend({
    reviewId: z.uuid(),
    action: estimateArchiveCommandSchema.shape.mode,
    confirmation: z.literal('confirm'),
  }),
  get_estimate_draft: aiEstimateLookupSchema,
  get_estimate_revision_draft: estimateRevisionLookup.extend({
    revision: estimateRevisionLookup.shape.revision.min(2),
  }),
  prepare_estimate_revision_draft: estimateRevisionLookup,
  confirm_estimate_revision_draft: reviseEstimateSchema.pick({ estimateId: true, expectedVersion: true }).extend({
    reviewId: z.uuid(),
    confirmation: z.literal('revise'),
  }),
  create_estimate_draft: createEstimateDraftSchema.pick({ submissionId: true, parentType: true }).extend({
    parentNumber: z.string().trim().regex(/^(?:LD|J|CU)-\d{1,10}$/i),
    fields: draftFields.extend({ details: draftFields.shape.details.unwrap().required({ name: true }) }),
  }),
  update_estimate_draft: updateDraft,
  update_estimate_revision_draft: updateDraft,
};

export function aiEstimateLookupToolSchema(name?: keyof typeof aiEstimateDraftInputs) {
  const schema = z.toJSONSchema(name ? aiEstimateDraftInputs[name] : aiEstimateLookupSchema, { io: 'input' });
  delete schema.$schema;
  return { ...schema, type: 'object' as const, additionalProperties: false };
}
