import { z } from 'zod';
import { captureCreateDraftSchema, captureSaveDraftSchema } from './lead-capture/commands';
import { captureContentSchema } from './lead-capture/configuration';

export const aiLeadCaptureDraftGrantsSchema = z.strictObject({
  'leadCapture.draft.detail': z.literal('workspace').optional(),
  'leadCapture.create': z.literal('enabled').optional(),
  'leadCapture.update': z.literal('workspace').optional(),
});

const content = captureContentSchema.pick({ title: true, intro: true, submitLabel: true, thankYou: true }).partial();
const name = captureCreateDraftSchema.shape.name;
const submissionId = captureCreateDraftSchema.shape.requestId;
const source = captureSaveDraftSchema.pick({ sourceId: true });

export const aiWebsiteDraftInputs = {
  search_website_drafts: z.strictObject({
    q: z.string().trim().min(2).max(200),
    page: z.number().int().min(1).max(1000).optional(),
    pageSize: z.union([z.literal(25), z.literal(50), z.literal(100)]).optional(),
  }),
  get_website_draft: source,
  create_website_draft: z.strictObject({ name, submissionId, content: content.optional() }),
  update_website_draft: source.extend({
    expectedVersion: captureSaveDraftSchema.shape.expectedVersion,
    expectedDraftVersion: captureSaveDraftSchema.shape.expectedDraftVersion,
    submissionId,
    name: name.optional(),
    content: content.optional(),
  }).refine(input => input.name !== undefined || Object.values(input.content ?? {}).some(value => value !== undefined)),
};

export function aiWebsiteDraftToolSchema(name: keyof typeof aiWebsiteDraftInputs) {
  const schema = z.toJSONSchema(aiWebsiteDraftInputs[name], { io: 'input' });
  delete schema.$schema;
  return { ...schema, type: 'object' as const, additionalProperties: false };
}
