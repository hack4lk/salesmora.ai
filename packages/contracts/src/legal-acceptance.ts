import { z } from 'zod';

export const legalAcceptanceRequestSchema = z.strictObject({
  termsDocumentId: z.uuid(),
  privacyDocumentId: z.uuid(),
  agreed: z.literal(true),
});
