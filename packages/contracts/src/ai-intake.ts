import { z } from 'zod';
import { intakeDetailQuerySchema, intakeQuerySchema, prepareIntakeReviewSchema } from './lead-capture';

const schemas = {
  list_pending_intake: intakeQuerySchema.pick({ page: true, pageSize: true }),
  get_pending_intake: intakeDetailQuerySchema.pick({ intakeId: true }),
};

type AIIntakeTool = keyof typeof schemas;
export type AIIntakeRead = {
  [K in AIIntakeTool]: { name: K; args: z.infer<(typeof schemas)[K]> };
}[AIIntakeTool];
export const aiIntakeTools = Object.keys(schemas) as AIIntakeTool[];

export function aiIntakeToolSchema(name: AIIntakeTool) {
  const schema = z.toJSONSchema(schemas[name], { io: 'input' });
  delete schema.$schema;
  return { ...schema, type: 'object' as const, additionalProperties: false };
}

export function parseAIIntakeRead(name: string, raw: unknown): AIIntakeRead {
  if (name === 'list_pending_intake') return { name, args: schemas[name].parse(raw) };
  if (name === 'get_pending_intake') return { name, args: schemas[name].parse(raw) };
  throw Error('Unsupported tool');
}

export const aiIntakeDismissalGrantsSchema = z.strictObject({
  'intake.dismiss': z.literal('workspace').optional(),
});

const dismissalTarget = intakeDetailQuerySchema.pick({ intakeId: true });
const reviewFields = prepareIntakeReviewSchema.shape;
export const aiIntakeDismissalInputs = {
  prepare_intake_dismissal: dismissalTarget.extend({ submissionId: reviewFields.requestId }),
  dismiss_intake: dismissalTarget.extend({
    expectedVersion: reviewFields.expectedVersion,
    reviewId: z.uuid(),
    submissionId: reviewFields.requestId,
    confirmation: z.literal('dismiss'),
  }),
};

export function aiIntakeDismissalToolSchema(name: keyof typeof aiIntakeDismissalInputs) {
  const schema = z.toJSONSchema(aiIntakeDismissalInputs[name], { io: 'input' });
  delete schema.$schema;
  return { ...schema, type: 'object' as const, additionalProperties: false };
}
