import { z } from 'zod';
import { workspaceRoleSchema } from './authorization/schemas';
import { workspacePlanIdSchema } from './billing';
import { aiCustomerManagementGrantsSchema } from './ai-customers';
import { aiEstimateDraftGrantsSchema } from './ai-estimates';
import { aiInvoiceDraftGrantsSchema } from './ai-invoices';
import { aiWorkOrderDraftGrantsSchema } from './ai-work-orders';
import { aiJobManagementGrantsSchema } from './ai-jobs';
import { aiMaterialManagementGrantsSchema } from './ai-materials';
import { aiServiceManagementGrantsSchema } from './ai-services';
import { aiLeadCaptureDraftGrantsSchema } from './ai-lead-capture';
import { aiCalendarGrantsSchema } from './ai-calendar';
import { aiFieldOperationGrantsSchema } from './ai-field-operations';
import { aiWorkflowGrantsSchema } from './ai-workflows';
import { aiReportsGrantsSchema } from './ai-reports';
import { aiIntegrationSetupGrantsSchema } from './ai-integrations';
import { aiOperationsGrantsSchema } from './ai-operations';
import { aiIntakeDismissalGrantsSchema } from './ai-intake';

export const aiModuleGrantsSchema = z.strictObject({
  ...aiEstimateDraftGrantsSchema.shape,
  ...aiInvoiceDraftGrantsSchema.shape,
  ...aiWorkOrderDraftGrantsSchema.shape,
  ...aiJobManagementGrantsSchema.shape,
  ...aiMaterialManagementGrantsSchema.shape,
  ...aiServiceManagementGrantsSchema.shape,
  ...aiLeadCaptureDraftGrantsSchema.shape,
  ...aiCalendarGrantsSchema.shape,
  ...aiFieldOperationGrantsSchema.shape,
  ...aiWorkflowGrantsSchema.shape,
  ...aiReportsGrantsSchema.shape,
  ...aiIntegrationSetupGrantsSchema.shape,
  ...aiIntakeDismissalGrantsSchema.shape,
  ...aiOperationsGrantsSchema.shape,
  'home.intake.detail': z.literal('enabled').optional(),
});
export type AIModuleGrants = z.infer<typeof aiModuleGrantsSchema>;
export const aiModuleGrantKeys = Object.keys(aiModuleGrantsSchema.shape) as (keyof AIModuleGrants)[];

export function intersectAIModuleGrants(current: AIModuleGrants, accepted: AIModuleGrants = current): AIModuleGrants {
  const grants: Record<string, string> = {};
  for (const key of aiModuleGrantKeys) {
    const live = current[key], reviewed = accepted[key];
    if (!live || !reviewed) continue;
    if (live === reviewed) grants[key] = live;
    else if (live === 'workspace') grants[key] = reviewed;
    else if (reviewed === 'workspace') grants[key] = live;
  }
  return aiModuleGrantsSchema.parse(grants);
}

export const aiApplicationSchema = z.enum(['claude', 'chatgpt', 'codex']);
export type AIApplication = z.infer<typeof aiApplicationSchema>;

export const aiConsentDecisionSchema = z.strictObject({
  accept: z.boolean(),
  confirmedLocalCodex: z.literal(true).optional(),
});
export type AIConsentDecision = z.infer<typeof aiConsentDecisionSchema>;

const userId = z.string().min(1).max(200);
export const aiConnectionsQuerySchema = z.strictObject({ workspace: z.uuid() });
export const aiConnectionChangeSchema = z.discriminatedUnion('action', [
  z.strictObject({ action: z.literal('disconnect'), workspaceId: z.uuid(), connectionId: z.uuid() }),
  z.strictObject({
    action: z.literal('eligibility'),
    workspaceId: z.uuid(),
    memberId: userId,
    enabled: z.boolean(),
  }),
]);
export type AIConnectionChange = z.infer<typeof aiConnectionChangeSchema>;

export const aiConnectionsSchema = z.strictObject({
  workspaceId: z.uuid(),
  viewerId: userId,
  canManage: z.boolean(),
  plan: workspacePlanIdSchema,
  used: z.number().int().nonnegative(),
  limit: z.number().int().nonnegative().nullable(),
  remaining: z.number().int().nonnegative().nullable(),
  members: z.array(
    z.strictObject({
      userId,
      name: z.string(),
      role: workspaceRoleSchema,
      enabled: z.boolean(),
      connections: z.array(z.strictObject({ id: z.uuid(), application: aiApplicationSchema })),
    }),
  ),
});
export type AIConnections = z.infer<typeof aiConnectionsSchema>;

export const aiConsentSubmissionSchema = z.strictObject({
  flow: z.uuid(),
  workspaceId: z.uuid(),
  decision: aiConsentDecisionSchema,
  customerGrants: aiCustomerManagementGrantsSchema.optional(),
  moduleGrants: aiModuleGrantsSchema.optional(),
});
export type AIConsentGrants = Pick<z.infer<typeof aiConsentSubmissionSchema>, 'customerGrants' | 'moduleGrants'>;
