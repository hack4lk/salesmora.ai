import { z } from 'zod';
import { aiApplicationSchema, aiModuleGrantsSchema } from './ai-connections';
import { aiCustomerManagementGrantsSchema } from './ai-customers';
import { createLeadSchema } from './lead';
import {
  assignLeadSchema,
  patchLeadSchema,
  leadArchiveSchema,
  moveLeadStageSchema,
  leadListQuerySchema,
} from './lead-read';

const scope = z.enum(['workspace', 'assigned']);
const identifier = z.string().min(1).max(200);
export const aiAccessClaimsSchema = z
  .object({
    sub: identifier,
    workspace: z.uuid(),
    connection: z.uuid(),
    application: aiApplicationSchema,
    client_id: identifier,
    azp: identifier,
    jti: identifier,
    scope: z.literal('offline_access'),
    iat: z.int().positive(),
    exp: z.int().positive(),
    grants: z.strictObject({
      'leads.read': scope,
      'leads.create': z.literal('enabled').optional(),
      'leads.update': scope.optional(),
      'leads.stage.update': scope.optional(),
      'leads.archive': z.literal('workspace').optional(),
      'leads.assign': z.literal('workspace').optional(),
      'leads.export': scope.optional(),
      'intake.read': z.literal('workspace').optional(),
      'customers.read': z.literal('workspace').optional(),
      ...aiCustomerManagementGrantsSchema.shape,
      'estimates.read': z.enum(['workspace', 'assigned_job']).optional(),
      ...aiModuleGrantsSchema.shape,
      'invoices.read': z.literal('workspace').optional(),
      'jobs.read': scope.optional(),
      'calendar.read': z.enum(['workspace', 'own_assigned']).optional(),
      'workorders.read': z.enum(['workspace', 'assigned_job']).optional(),
      'materials.read': z.literal('enabled').optional(),
      'workflows.read': z.literal('enabled').optional(),
      'reports.read': scope.optional(),
      'leadCapture.read': z.literal('workspace').optional(),
      'integrations.read': z.literal('enabled').optional(),
      'home.access': scope.optional(),
      'settings.business.read': z.literal('enabled').optional(),
    }),
  })
  .refine((c) => c.client_id === c.azp && c.exp > c.iat && c.exp - c.iat <= 900);
export type AIReadAuthority = Pick<z.infer<typeof aiAccessClaimsSchema>, 'sub' | 'workspace' | 'grants'>;

const {
  q,
  stages,
  sources,
  ownerIds,
  created,
  from,
  to,
  attention,
  archived,
  sort,
  direction,
  page,
  pageSize,
} = leadListQuerySchema.shape;
const filters = { q, stages, sources, ownerIds, created, from, to, attention, archived };
const pagination = { page, pageSize };
const leadId = z
  .union([z.uuid(), z.string().regex(/^LD-\d{1,10}$/i)])
  .describe('SalesMora lead UUID or LD number');
const schemas = {
  search_leads: z.strictObject({ ...filters, sort, direction, ...pagination }),
  get_lead_pipeline: z.strictObject(filters),
  get_lead: z.strictObject({ leadId }),
  get_lead_notes: z.strictObject({ leadId, ...pagination }),
  get_lead_assignees: z.strictObject(pagination),
};
export type AILeadTool = keyof typeof schemas;
export type AILeadRead = { [K in AILeadTool]: { name: K; args: z.infer<(typeof schemas)[K]> } }[AILeadTool];
export const aiLeadTools = Object.keys(schemas) as AILeadTool[];
export function aiLeadToolSchema(name: AILeadTool) {
  const schema = z.toJSONSchema(schemas[name], { io: 'input' });
  delete schema.$schema;
  return { ...schema, type: 'object' as const, additionalProperties: false };
}
export function parseAILeadRead(name: string, raw: unknown): AILeadRead {
  if (!Object.hasOwn(schemas, name)) throw Error('Unsupported tool');
  const args = schemas[name as AILeadTool].parse(raw);
  if ('q' in args && args.q.length === 1) throw Error('Search requires at least two characters');
  return { name, args } as AILeadRead;
}

const changeSchemas = {
  create_lead: createLeadSchema.omit({ workspaceId: true }),
  update_lead: patchLeadSchema.omit({ workspaceId: true }),
  assign_lead: assignLeadSchema.omit({ workspaceId: true }),
  change_lead_stage: z
    .strictObject({
      ...leadArchiveSchema.omit({ workspaceId: true }).shape,
      to: moveLeadStageSchema.shape.to,
      reason: moveLeadStageSchema.shape.reason,
    })
    .refine((args) => args.to === 'lost' || !args.reason),
  archive_lead: leadArchiveSchema.omit({ workspaceId: true }),
  restore_lead: leadArchiveSchema.omit({ workspaceId: true }),
};
export type AILeadChangeName = keyof typeof changeSchemas;
export type AILeadChange = {
  [K in AILeadChangeName]: { name: K; args: z.infer<(typeof changeSchemas)[K]> };
}[AILeadChangeName];
export const aiLeadChanges = Object.keys(changeSchemas) as AILeadChangeName[];
export function aiChangeSchema(name: AILeadChangeName) {
  const schema = z.toJSONSchema(changeSchemas[name], { io: 'input' });
  delete schema.$schema;
  return { ...schema, type: 'object' as const, additionalProperties: false };
}
export function parseAILeadChange(name: string, raw: unknown): AILeadChange {
  if (!Object.hasOwn(changeSchemas, name)) throw Error('Unsupported tool');
  const args = changeSchemas[name as AILeadChangeName].parse(raw);
  return { name, args } as AILeadChange;
}
