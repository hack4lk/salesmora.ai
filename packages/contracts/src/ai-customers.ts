import { z } from 'zod';
import { customerQuerySchema, customerValuesSchema } from './customer';

export const aiCustomerManagementGrantsSchema = z.strictObject({
  'customers.detail': z.literal('workspace').optional(),
  'customers.create': z.literal('enabled').optional(),
  'customers.update': z.literal('workspace').optional(),
  'customers.archive': z.literal('workspace').optional(),
  'customers.export': z.literal('workspace').optional(),
});
export type AICustomerManagementGrants = z.infer<typeof aiCustomerManagementGrantsSchema>;
export const aiCustomerManagementPermissions = Object.keys(aiCustomerManagementGrantsSchema.shape) as
  (keyof AICustomerManagementGrants)[];

export function intersectAICustomerManagementGrants(
  current: AICustomerManagementGrants,
  approved: AICustomerManagementGrants = current,
) {
  return aiCustomerManagementGrantsSchema.parse(Object.fromEntries(
    aiCustomerManagementPermissions
      .filter((key) => current[key] && current[key] === approved[key])
      .map((key) => [key, current[key]]),
  ));
}

export const aiCustomerLookupSchema = customerQuerySchema.pick({ page: true, pageSize: true }).extend({
  q: customerQuerySchema.shape.q.removeDefault().min(2),
});
export type AICustomerLookup = z.infer<typeof aiCustomerLookupSchema>;

const number = z.string().trim().regex(/^CU-\d{1,10}$/i);
const values = customerValuesSchema.in.pick({
  name: true, type: true, companyName: true, email: true, phone: true, location: true,
});
export const aiCustomerPatchSchema = values.omit({ type: true }).partial()
  .refine((changes) => Object.values(changes).some((value) => value !== undefined));
export type AICustomerPatch = z.infer<typeof aiCustomerPatchSchema>;
const expected = { customerId: z.uuid(), expectedVersion: z.int().positive(), submissionId: z.uuid() };

export const aiCustomerToolInputs = {
  search_customers: aiCustomerLookupSchema,
  get_customer: z.strictObject({ number }),
  create_customer: z.strictObject({
    submissionId: z.uuid(),
    values: values.partial({ companyName: true, email: true, phone: true, location: true }),
    allowDuplicate: z.boolean().default(false),
  }),
  update_customer: z.strictObject({ ...expected, changes: aiCustomerPatchSchema }),
  archive_customer: z.strictObject(expected),
  restore_customer: z.strictObject(expected),
  export_customers: z.strictObject({}),
};

export function aiCustomerToolSchema(name: keyof typeof aiCustomerToolInputs) {
  const schema = z.toJSONSchema(aiCustomerToolInputs[name], { io: 'input' });
  delete schema.$schema;
  return { ...schema, type: 'object' as const, additionalProperties: false };
}
