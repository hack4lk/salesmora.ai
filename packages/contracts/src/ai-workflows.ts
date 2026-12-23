import { z } from 'zod';
import { workflowCommandSchema } from './workflows';

export const aiWorkflowGrantsSchema = z.strictObject({
  'workflows.detail': z.literal('enabled').optional(),
  'workflows.pause': z.literal('enabled').optional(),
});

const target = z.strictObject({ workflowId: workflowCommandSchema.shape.id });
export const aiWorkflowInputs = {
  search_workflows: z.strictObject({
    q: z.string().trim().min(2).max(120),
    page: z.number().int().min(1).max(1000).optional(),
    pageSize: z.union([z.literal(25), z.literal(50), z.literal(100)]).optional(),
  }),
  get_workflow: target,
  pause_workflow: target.extend({
    expectedVersion: workflowCommandSchema.shape.version,
    submissionId: z.uuid(),
  }),
};

export function aiWorkflowToolSchema(name: keyof typeof aiWorkflowInputs) {
  const schema = z.toJSONSchema(aiWorkflowInputs[name], { io: 'input' });
  delete schema.$schema;
  return { ...schema, type: 'object' as const, additionalProperties: false };
}
