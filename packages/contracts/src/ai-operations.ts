import { z } from 'zod';
import { aiWebsiteDraftInputs } from './ai-lead-capture';
import { activityReportFiltersSchema } from './reports/activity';
import { calendarScheduledQuerySchema } from './reports/calendar-scheduled';
import { estimateDecisionsQuerySchema } from './reports/estimate-decisions';
import { invoiceReportQuerySchema } from './reports/invoice-report';
import { jobLifecycleQuerySchema } from './reports/job-lifecycle';

const enabled = z.literal('enabled').optional();
const assignmentScope = z.enum(['workspace', 'assigned']).optional();
const jobAssignmentScope = z.enum(['workspace', 'assigned_job']).optional();

export const aiOperationsGrantsSchema = z.strictObject({
  'workflows.configuration': enabled,
  'workflows.publish.handoff': enabled,
  'workflows.resume.handoff': enabled,
  'workflows.run.handoff': enabled,
  'leadCapture.published.detail': enabled,
  'leadCapture.revision.draft': enabled,
  'leadCapture.publish.handoff': enabled,
  'leadCapture.pause.handoff': enabled,
  'leadCapture.gmail.handoff': enabled,
  'integrations.providers.detail': enabled,
  'materials.price.detail': enabled,
  'materials.export.handoff': enabled,
  'settings.defaults.detail': enabled,
  'reports.operations.scope': assignmentScope,
  'reports.scope.leads.read': assignmentScope,
  'reports.scope.jobs.read': assignmentScope,
  'reports.scope.calendar.read': z.enum(['workspace', 'own_assigned']).optional(),
  'reports.scope.estimates.read': jobAssignmentScope,
  'reports.scope.invoices.read': z.literal('workspace').optional(),
  'reports.scope.customers.read': z.literal('workspace').optional(),
  'reports.scope.workorders.read': jobAssignmentScope,
  'reports.scope.leads.archive': assignmentScope,
  'reports.scope.estimates.archive': jobAssignmentScope,
  'reports.scope.customers.archive': z.literal('workspace').optional(),
  'reports.jobs.summary': enabled,
  'reports.calendar.summary': enabled,
  'reports.estimates.summary': enabled,
  'reports.invoices.summary': enabled,
  'reports.activity.summary': enabled,
  'reports.summary.export': enabled,
  'home.jobs.summary': assignmentScope,
  'home.activity.detail': assignmentScope,
  'home.activity.leads': assignmentScope,
  'home.activity.jobs': assignmentScope,
  'home.activity.leadArchive': assignmentScope,
});

export const aiWorkflowConfigurationInput = z.strictObject({ workflowId: z.uuid() });
export const aiCapturePublishedInput = aiWebsiteDraftInputs.get_website_draft;
export const aiCaptureRevisionStartInput = aiCapturePublishedInput.extend({
  expectedVersion: z.number().int().min(1).max(2147483646),
  submissionId: z.uuid(),
});
export const aiCaptureRevisionEditInput = aiCaptureRevisionStartInput.extend({
  expectedDraftVersion: z.number().int().min(1).max(2147483646),
  content: aiWebsiteDraftInputs.update_website_draft.shape.content.unwrap().refine(value => Object.keys(value).length > 0),
});
export const aiSavedProviderInput = z.strictObject({ provider: z.enum(['square', 'mailchimp', 'constant-contact']) });
export const aiMaterialPriceInput = z.strictObject({ materialId: z.uuid() });
export const aiOperationalDefaultsInput = z.strictObject({ area: z.enum(['estimates', 'leads', 'work-orders']) });

const period = z.strictObject({ from: z.iso.date(), to: z.iso.date() }).refine(({ from, to }) =>
  from >= '0001-01-01' && from <= to && Date.parse(to) - Date.parse(from) < 30 * 86_400_000,
  'Choose up to 30 calendar dates.');

export const aiJobSummaryInput = z.strictObject({
  period, filters: jobLifecycleQuerySchema.shape.filters, selectedView: jobLifecycleQuerySchema.shape.selectedView.default('created'),
});
export const aiCalendarSummaryInput = z.strictObject({
  period, filters: calendarScheduledQuerySchema.shape.filters, selected: calendarScheduledQuerySchema.shape.selected,
});
export const aiEstimateSummaryInput = z.strictObject({
  period, filters: estimateDecisionsQuerySchema.shape.filters, selected: estimateDecisionsQuerySchema.shape.selected,
});
export const aiInvoiceSummaryInput = z.strictObject({
  period, view: invoiceReportQuerySchema.shape.view, selected: invoiceReportQuerySchema.shape.selected,
});
export const aiActivitySummaryInput = z.strictObject({
  period, filters: activityReportFiltersSchema.omit({ actors: true }).optional(),
});

export const aiWorkflowHandoffInput = z.discriminatedUnion('action', [
  z.strictObject({ action: z.literal('publish'), workflowId: z.uuid().optional() }),
  aiWorkflowConfigurationInput.extend({ action: z.literal('resume') }),
  aiWorkflowConfigurationInput.extend({ action: z.literal('run-now') }),
]);
export const aiCaptureHandoffInput = aiCapturePublishedInput.extend({
  action: z.enum(['publish', 'activate', 'pause', 'gmail-setup']),
});

export const aiOperationsEmptyInput = z.strictObject({});

export function aiOperationsToolSchema(schema: z.ZodType) {
  const json = z.toJSONSchema(schema, { io: 'input' });
  delete json.$schema;
  return { ...json, type: 'object' as const };
}
