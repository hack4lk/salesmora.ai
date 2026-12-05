import { z } from 'zod';

export const customerMarketingTriggers = ['first-job-created', 'customer-created'] as const;
export type CustomerMarketingTrigger = (typeof customerMarketingTriggers)[number];
const trigger = z.enum(customerMarketingTriggers);
const destinationId = z.string().regex(/^[a-zA-Z0-9_-]{1,128}$/);

export const mailchimpSettingsCommand = z.union([
  z.object({ type: z.enum(['disable', 'disconnect']) }).strict(),
  z.object({ type: z.literal('test'), values: z.object({ destinationId, trigger: trigger.optional() }).strict() }).strict(),
  z.object({ type: z.enum(['enable', 'save']), values: z.object({ destinationId, trigger }).strict() }).strict(),
]);

export const mailchimpApiKeyCommand = z.object({
  workspaceId: z.uuid(),
  apiKey: z.string().trim().max(512).regex(/^[A-Za-z0-9]+-[a-z]{2}[0-9]{1,4}$/),
}).strict();
