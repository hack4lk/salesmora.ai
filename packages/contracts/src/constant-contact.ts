import { z } from 'zod';
import { customerMarketingTriggers } from './mailchimp';

const destinationId = z.uuid();
export const constantContactSettingsCommand = z.discriminatedUnion('type', [
  z.object({ type: z.literal('disconnect') }).strict(),
  z.object({ type: z.literal('disable') }).strict(),
  z.object({ type: z.literal('enable'), values: z.object({ destinationId, trigger: z.enum(customerMarketingTriggers) }).strict() }).strict(),
  z.object({ type: z.literal('test'), values: z.object({ destinationId }).strict() }).strict(),
  z.object({ type: z.literal('save'), values: z.object({ destinationId, trigger: z.enum(customerMarketingTriggers) }).strict() }).strict(),
]);
