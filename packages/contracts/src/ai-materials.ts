import { z } from 'zod';
import { materialFieldsSchema, materialMutationSchema, materialPatchSchema, materialQuerySchema } from './material';

export const aiMaterialLookupSchema = z.strictObject({
  sku: z.string().trim().min(1).max(80).describe('Exact catalog SKU, such as CP-12'),
});
export type AIMaterialLookup = z.infer<typeof aiMaterialLookupSchema>;

export const aiMaterialManagementGrantsSchema = z.strictObject({
  'materials.detail': z.literal('enabled').optional(),
  'materials.manage': z.literal('enabled').optional(),
});
export type AIMaterialManagementGrants = z.infer<typeof aiMaterialManagementGrantsSchema>;

const fields = { name: true, sku: true, unit: true, category: true, supplier: true } as const;
const versioned = materialMutationSchema.options[3].pick({ materialId: true, expectedVersion: true, submissionId: true });
export const aiMaterialInputs = {
  search_materials: materialQuerySchema.pick({ page: true, pageSize: true }).extend({
    q: z.string().trim().min(2).max(200),
  }),
  get_material: versioned.pick({ materialId: true }),
  create_material: z.strictObject({ submissionId: versioned.shape.submissionId, item: materialFieldsSchema.pick(fields) }),
  update_material: versioned.extend({
    item: materialPatchSchema.pick(fields).refine(item => Object.values(item).some(value => value !== undefined)),
  }),
  archive_material: versioned,
  restore_material: versioned,
};

export function aiMaterialLookupToolSchema(name?: keyof typeof aiMaterialInputs) {
  const schema = z.toJSONSchema(name ? aiMaterialInputs[name] : aiMaterialLookupSchema, { io: 'input' });
  delete schema.$schema;
  return { ...schema, type: 'object' as const, additionalProperties: false };
}
