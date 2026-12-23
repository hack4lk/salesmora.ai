import { z } from 'zod';
import { createWorkOrderSchema, workOrderMutationSchema, workOrderStatusSchema } from './work-order';

export const aiWorkOrderLookupSchema = z.strictObject({
  workOrderNumber: z.string().trim().regex(/^[Ww][Oo]-(?:\d{4}|[1-9]\d{4,9})$/)
    .refine(value => {
      const number = Number(value.slice(3));
      return number > 0 && number <= 2147483647;
    })
    .describe('Exact SalesMora work-order number, such as WO-0042'),
});
export type AIWorkOrderLookup = z.infer<typeof aiWorkOrderLookupSchema>;

export const aiWorkOrderDraftGrantsSchema = z.strictObject({
  'workorders.draft.detail': z.literal('workspace').optional(),
  'workorders.create': z.literal('enabled').optional(),
  'workorders.update': z.literal('workspace').optional(),
  'workorders.operational.detail': z.enum(['workspace', 'assigned_job']).optional(),
});
export type AIWorkOrderDraftGrants = z.infer<typeof aiWorkOrderDraftGrantsSchema>;

const edit = workOrderMutationSchema.options[0].shape;
export const aiWorkOrderDraftInputs = {
  search_work_orders: z.strictObject({
    search: z.string().trim().min(2).max(120),
    status: workOrderStatusSchema.optional(),
  }),
  get_work_order: aiWorkOrderLookupSchema,
  get_work_order_draft: aiWorkOrderLookupSchema,
  create_work_order_draft: createWorkOrderSchema.pick({ title: true, submissionId: true }).extend({
    jobNumber: z.string().trim().regex(/^J-\d{1,10}$/i),
  }),
  update_work_order_draft: z.strictObject({
    workOrderId: edit.workOrderId, submissionId: edit.submissionId, expectedVersion: edit.expectedVersion,
    title: edit.title, instructions: edit.instructions, safetyNotes: edit.safetyNotes,
  })
    .refine((input) => input.title !== undefined || input.instructions !== undefined || input.safetyNotes !== undefined),
};

export function aiWorkOrderLookupToolSchema(name?: keyof typeof aiWorkOrderDraftInputs) {
  const schema = z.toJSONSchema(name ? aiWorkOrderDraftInputs[name] : aiWorkOrderLookupSchema, { io: 'input' });
  delete schema.$schema;
  return { ...schema, type: 'object' as const, additionalProperties: false };
}
