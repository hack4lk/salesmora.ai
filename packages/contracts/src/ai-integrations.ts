import { z } from 'zod';

export const aiIntegrationSetupGrantsSchema = z.strictObject({
  'integrations.setup.detail': z.literal('enabled').optional(),
});

export const aiIntegrationSetupInputSchema = z.strictObject({
  provider: z.enum(['google-calendar', 'quickbooks']),
});

export function aiIntegrationSetupToolSchema() {
  const schema = z.toJSONSchema(aiIntegrationSetupInputSchema, { io: 'input' });
  delete schema.$schema;
  return { ...schema, type: 'object' as const, additionalProperties: false };
}
