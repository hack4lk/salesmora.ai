import { z } from 'zod';
import { saveServiceSettingsSchema, serviceSettingsCommandSchema } from './services';

export const aiServiceManagementGrantsSchema = z.strictObject({
  'settings.services.detail': z.literal('enabled').optional(),
  'settings.services.manage': z.literal('enabled').optional(),
});

const [, add, rename, archive] = serviceSettingsCommandSchema.options;
const versioned = z.strictObject({
  expectedVersion: archive.shape.expectedVersion,
  serviceId: archive.shape.serviceId,
  submissionId: saveServiceSettingsSchema.shape.requestId,
});
export const aiServiceInputs = {
  search_services: z.strictObject({
    q: z.string().trim().max(100).optional(),
    page: z.number().int().min(1).max(1000).optional(),
    pageSize: z.union([z.literal(25), z.literal(50), z.literal(100)]).optional(),
  }),
  create_service: versioned.omit({ serviceId: true }).extend({ name: add.shape.name }),
  rename_service: versioned.extend({ name: rename.shape.name }),
  archive_service: versioned,
  restore_service: versioned,
};

export function aiServiceToolSchema(name: keyof typeof aiServiceInputs) {
  const schema = z.toJSONSchema(aiServiceInputs[name], { io: 'input' });
  delete schema.$schema;
  return { ...schema, type: 'object' as const, additionalProperties: false };
}
