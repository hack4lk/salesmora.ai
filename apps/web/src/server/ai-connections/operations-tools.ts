import 'server-only';

import {
  aiActivitySummaryInput, aiCalendarSummaryInput, aiCaptureHandoffInput, aiCapturePublishedInput, aiCaptureRevisionEditInput,
  aiCaptureRevisionStartInput, aiEstimateSummaryInput, aiInvoiceSummaryInput, aiJobSummaryInput, aiMaterialPriceInput,
  aiOperationsEmptyInput, aiOperationsToolSchema, aiOperationalDefaultsInput, aiSavedProviderInput, aiWorkflowConfigurationInput, aiWorkflowHandoffInput,
  type AIModuleGrants, type AIReadAuthority, type PermissionId,
} from '@salesmora/contracts';
import {
  changeAIWebsiteRevision, checkAIMaterialExport, openAIWebsiteReview, openAIWorkflowReview, readAIHomeActivity,
  readAIHomeJobSummary, readAIMaterialPrice, readAIOperationalDefaults, readAIPublishedWebsite, readAIReportSummary,
  readAISavedProviderStatus, readAIWorkflowConfiguration, type Knex,
} from '@salesmora/data';
import { requireDefaultInvoiceWorkspace } from '../reports/invoice-workspace';

type ToolContext = {
  db: Knex;
  authority: AIReadAuthority;
  enabled: readonly PermissionId[];
  url: (path: string) => string;
};
type Operation = {
  tool: { name: string; description: string; inputSchema: { type: 'object' }; annotations: { readOnlyHint: boolean; destructiveHint: boolean; idempotentHint: boolean } };
  permissions: readonly PermissionId[];
  grants: readonly (keyof AIModuleGrants)[];
  run: (context: ToolContext, input: unknown) => Promise<object>;
};

function operation(
  name: string, description: string, schema: Parameters<typeof aiOperationsToolSchema>[0], permissions: readonly PermissionId[], grants: Operation['grants'],
  run: Operation['run'], writesDraft = false,
): Operation {
  return { tool: { name, description, inputSchema: aiOperationsToolSchema(schema),
    annotations: { readOnlyHint: !writesDraft, destructiveHint: false, idempotentHint: true } }, permissions, grants, run };
}

const empty = aiOperationsEmptyInput;
const reports = [
  ['jobs', 'Job creation, completion, cancellation and reopening counts', aiJobSummaryInput],
  ['calendar', 'scheduled Calendar visits and busy-person-day counts', aiCalendarSummaryInput],
  ['estimates', 'Estimate acceptance and decline counts', aiEstimateSummaryInput],
  ['invoices', 'issued, voided, outstanding, overdue or paid Invoice counts', aiInvoiceSummaryInput],
  ['activity', 'counts of permitted recent activity events', aiActivitySummaryInput],
] as const;

const operations = [
  operation('get_workflow_configuration', 'Read the rule, status, version, notification channels and queued and held step counts for an exact Workflow UUID.',
    aiWorkflowConfigurationInput, ['workflows.read'], ['workflows.configuration'], async ({ db, authority, enabled, url }, input) => ({
      ...await readAIWorkflowConfiguration(db, authority, enabled, input), workflowsUrl: url('/workflows'),
    })),
  operation('open_workflow_review', 'Open signed-in Workflows to create or edit a proposal, review publication, resume a workflow or review Run now. For an existing workflow, use its UUID and find the named row. This opens a link only.',
    aiWorkflowHandoffInput, ['workflows.read'], ['workflows.publish.handoff', 'workflows.resume.handoff', 'workflows.run.handoff'],
    async ({ db, authority, enabled, url }, input) => ({
      ...await openAIWorkflowReview(db, authority, enabled, input), workflowsUrl: url('/workflows'),
    })),
  operation('get_published_website_source', 'Read approved form copy, field types, required flags, status and versions for an exact published website source UUID.',
    aiCapturePublishedInput, ['leadCapture.read'], ['leadCapture.published.detail'], async ({ db, authority, enabled, url }, input) => {
      const source = await readAIPublishedWebsite(db, authority, enabled, input);
      return { ...source, leadCaptureUrl: url(`/lead-capture/${source.id}`) };
    }),
  ...([
    ['start_website_revision', 'Start an unpublished revision of a published website form. Supply the source UUID, expected source version and a unique submission UUID.', aiCaptureRevisionStartInput, 'start'],
    ['update_website_revision', 'Edit only the title, introduction, submit label or thank-you copy of an unpublished website revision. Supply both versions and a unique submission UUID.', aiCaptureRevisionEditInput, 'edit'],
  ] as const).map(([name, description, schema, action]) => operation(name, description, schema, ['leadCapture.read', 'leadCapture.update'],
    ['leadCapture.revision.draft'], async ({ db, authority, enabled, url }, input) => {
      const revision = await changeAIWebsiteRevision(db, authority, enabled, input, action);
      return { ...revision, leadCaptureUrl: url(`/lead-capture/${revision.id}`) };
    }, true)),
  operation('open_lead_capture_review', 'Open the signed-in website source for publication, activation or pause review, or open setup for an existing Gmail source. This opens a link only.',
    aiCaptureHandoffInput, ['leadCapture.read'], ['leadCapture.publish.handoff', 'leadCapture.pause.handoff', 'leadCapture.gmail.handoff'],
    async ({ db, authority, enabled, url }, input) => {
      const source = await openAIWebsiteReview(db, authority, enabled, input);
      return { ...source, leadCaptureUrl: url(`/lead-capture/${source.id}${source.action === 'gmail-setup' ? '/setup' : ''}`) };
    }),
  ...reports.map(([area, description, schema]) => operation(`summarize_${area}_report`,
    `Read ${description} for up to 30 workspace-local dates. Opens the filtered report in SalesMora. Manual export requires separate access.`,
    schema, ['reports.read'], [`reports.${area}.summary`], async ({ db, authority, enabled, url }, input) => {
      if (area === 'invoices') await requireDefaultInvoiceWorkspace(authority.sub, authority.workspace);
      const { canExport, ...result } = await readAIReportSummary(db, authority, enabled, input, area);
      const reportUrl = new URL(url(`/reports/${area}`));
      reportUrl.searchParams.set('query', JSON.stringify(result.query));
      return { ...result, reportUrl: reportUrl.href, ...(canExport ? { manualExportUrl: reportUrl.href } : {}) };
    })),
  operation('get_home_jobs_summary', 'Read Home totals for active jobs and jobs needing attention under the current Job scope.',
    empty, ['home.access', 'jobs.read'], ['home.jobs.summary'], async ({ db, authority, enabled, url }, input) => {
      empty.parse(input);
      return { ...await readAIHomeJobSummary(db, authority, enabled), jobsUrl: url('/jobs') };
    }),
  operation('get_home_recent_activity', 'Read up to five recent events on visible Leads and Jobs, with links to the records.',
    empty, ['home.access'], ['home.activity.detail'], async ({ db, authority, enabled, url }, input) => {
      empty.parse(input);
      const rows = await readAIHomeActivity(db, authority, enabled);
      return { rows: rows.map(({ recordId, ...row }) => ({ ...row,
        recordUrl: url(`/${row.domain === 'lead' ? 'leads' : 'jobs'}/${recordId}`),
      })) };
    }),
  operation('get_material_selling_price', 'Read the catalog selling price in cents for an active material UUID. Requires workspace-wide selling-price access.',
    aiMaterialPriceInput, ['materials.read', 'workorders.view_prices'], ['materials.price.detail'],
    ({ db, authority, enabled }, input) => readAIMaterialPrice(db, authority, enabled, input)),
  operation('export_materials', 'Open Materials to select and confirm a CSV export in signed-in SalesMora. This returns a link only.',
    empty, ['materials.read', 'materials.manage'], ['materials.export.handoff'],
    async ({ db, authority, enabled, url }, input) => {
      empty.parse(input);
      await checkAIMaterialExport(db, authority, enabled);
      return { materialsUrl: url('/materials') };
    }),
  operation('get_saved_provider_status', 'Read saved configuration status for Square, Mailchimp or Constant Contact and open its signed-in settings panel.',
    aiSavedProviderInput, ['integrations.read'], ['integrations.providers.detail'], async ({ db, authority, enabled, url }, input) => {
      const status = await readAISavedProviderStatus(db, authority, enabled, input);
      const integrationsUrl = new URL(url('/integrations'));
      integrationsUrl.searchParams.set('integration', status.provider);
      return { ...status, integrationsUrl: integrationsUrl.href };
    }),
  operation('get_operational_defaults', 'Read Estimate validity and service-address defaults, the default Lead assignment mode or the Work Order sign-off requirement.',
    aiOperationalDefaultsInput, ['settings.business.read'], ['settings.defaults.detail'], async ({ db, authority, enabled, url }, input) => {
      const result = await readAIOperationalDefaults(db, authority, enabled, input);
      return { ...result, settingsUrl: url(`/settings/${result.area}`) };
    }),
];

export function availableOperationsTools(authority: AIReadAuthority, enabled: readonly PermissionId[]) {
  return operations.filter(({ permissions, grants }) =>
    permissions.every(permission => enabled.includes(permission)) && grants.some(grant => authority.grants[grant]));
}
