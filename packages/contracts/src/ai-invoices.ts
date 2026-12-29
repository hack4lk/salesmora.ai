import { z } from 'zod';
import { aiManualDraftItemsSchema } from './ai-estimates';
import { createInvoiceDraftSchema, invoiceDraftListQuerySchema, invoiceDraftValuesSchema, updateInvoiceDraftSchema } from './invoice-draft';

export const aiInvoiceLookupSchema = z.strictObject({
  invoiceNumber: z.string().trim().regex(/^[Ii][Nn][Vv]-\d{4,10}$/)
    .refine(value => {
      const number = Number(value.slice(4));
      return number > 0 && number <= 2147483647;
    })
    .describe('Exact issued SalesMora invoice number, such as INV-0042'),
});
export type AIInvoiceLookup = z.infer<typeof aiInvoiceLookupSchema>;

export const aiInvoiceDraftGrantsSchema = z.strictObject({
  'invoices.draft.detail': z.literal('workspace').optional(),
  'invoices.create': z.literal('workspace').optional(),
  'invoices.update': z.literal('workspace').optional(),
  'invoices.issued.detail': z.literal('workspace').optional(),
  'invoices.conversion.handoff': z.enum(['workspace', 'assigned_job']).optional(),
  'invoices.action.handoff': z.literal('workspace').optional(),
  'invoices.changeOrders.detail': z.literal('workspace').optional(),
});
export type AIInvoiceDraftGrants = z.infer<typeof aiInvoiceDraftGrantsSchema>;

const { details, terms, scope } = invoiceDraftValuesSchema.shape;
const draftFields = z.strictObject({
  details: details.omit({ ownerId: true }).partial().optional(),
  items: aiManualDraftItemsSchema.optional(),
  terms: terms.partial().optional(),
  scope: scope.optional(),
});
export type AIInvoiceDraftFields = z.infer<typeof draftFields>;
export const aiInvoiceDraftInputs = {
  review_invoice_action: z.strictObject({ operation: z.discriminatedUnion('action', [
    z.strictObject({ action: z.literal('issue'), invoiceId: z.uuid() }),
    aiInvoiceLookupSchema.extend({
      action: z.enum(['send', 'resend', 'record_payment', 'correct_payment', 'reverse_payment', 'void']),
    }),
  ]) }),
  search_issued_invoices: z.strictObject({
    search: z.string().trim().min(2).max(120),
  }),
  get_issued_invoice: aiInvoiceLookupSchema,
  open_invoice_conversion: z.strictObject({ estimateId: z.uuid() }),
  search_invoice_drafts: invoiceDraftListQuerySchema.pick({ pageSize: true }).extend({
    search: z.string().trim().min(2).max(200),
    page: z.int().min(1).max(100000).default(1),
    pageSize: invoiceDraftListQuerySchema.shape.pageSize.default(25),
  }),
  get_invoice_draft: updateInvoiceDraftSchema.pick({ invoiceId: true }),
  create_invoice_draft: z.strictObject({
    submissionId: createInvoiceDraftSchema.shape.submissionId,
    customerNumber: z.string().trim().regex(/^CU-\d{1,10}$/i),
    fields: draftFields.extend({ details: draftFields.shape.details.unwrap().required({ name: true }) }),
  }),
  update_invoice_draft: updateInvoiceDraftSchema.pick({ invoiceId: true, expectedVersion: true }).extend({
    submissionId: createInvoiceDraftSchema.shape.submissionId,
    fields: draftFields.refine((fields) => fields.items !== undefined || fields.scope !== undefined ||
      [fields.details, fields.terms].some((section) => section && Object.keys(section).length > 0)),
  }),
};

export function aiInvoiceLookupToolSchema(name?: keyof typeof aiInvoiceDraftInputs) {
  const schema = z.toJSONSchema(name ? aiInvoiceDraftInputs[name] : aiInvoiceLookupSchema, { io: 'input' });
  delete schema.$schema;
  return { ...schema, type: 'object' as const, additionalProperties: false };
}
