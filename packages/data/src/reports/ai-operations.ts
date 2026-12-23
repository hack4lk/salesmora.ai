import type { Knex } from 'knex';
import {
  activityReportQuerySchema, aiActivitySummaryInput, aiCalendarSummaryInput, aiEstimateSummaryInput,
  aiInvoiceSummaryInput, aiJobSummaryInput, calendarScheduledQuerySchema, estimateDecisionsQuerySchema,
  invoiceReportQuerySchema, jobLifecycleQuerySchema, type AIReadAuthority, type PermissionId,
} from '@salesmora/contracts';
import { resolveAuthorizedCollectionScope } from '@salesmora/domain';
import { AuthorizationAccessError, withCurrentWorkspaceRead } from '../authorization/store';
import { readActivityReportWithAuthorityInTransaction } from './activity-read';
import { readCalendarReportWithAuthorityInTransaction } from './calendar-read';
import { canExportCalendarDataset, resolveCalendarExportAccess } from './calendar-export-access';
import { readEstimateReportWithAuthorityInTransaction } from './estimate-read';
import { readInvoiceReportWithAuthorityInTransaction } from './invoice-read';
import { readJobReportWithAuthorityInTransaction } from './job-read';

const sourceReads = ['leads.read', 'jobs.read', 'calendar.read', 'estimates.read', 'invoices.read',
  'customers.read', 'workorders.read'] as const;
const optionalArchiveReads = ['leads.archive', 'estimates.archive', 'customers.archive'] as const;

export async function readAIReportSummary(db: Knex, authority: AIReadAuthority, enabled: readonly PermissionId[], raw: unknown,
  area: 'jobs' | 'calendar' | 'estimates' | 'invoices' | 'activity') {
  const signedScope = authority.grants['reports.operations.scope'];
  if (!signedScope || authority.grants[`reports.${area}.summary`] !== 'enabled') throw new AuthorizationAccessError();
  const identity = { workspaceId: authority.workspace, userId: authority.sub };
  return withCurrentWorkspaceRead(db, identity, enabled, async (trx, live) => {
    const reportScope = resolveAuthorizedCollectionScope(live, 'reports.read');
    if (area !== 'invoices' && (!reportScope.allowed || signedScope === 'assigned' && reportScope.scope !== 'assigned'))
      throw new AuthorizationAccessError();
    const signedSources = sourceReads.filter(permission => {
      const accepted = authority.grants[`reports.scope.${permission}`];
      const signed = authority.grants[permission];
      const current = resolveAuthorizedCollectionScope(live, permission);
      return current.allowed && [accepted, signed].every(scope => scope === 'workspace' || scope === current.scope);
    });
    // Restrict the native readers before they query evidence. A newly broadened source needs renewed consent.
    const context = {
      ...live,
      enabledPermissions: live.enabledPermissions.filter(permission =>
        (!sourceReads.some(source => source === permission) || signedSources.some(source => source === permission)) &&
        !optionalArchiveReads.some(source => source === permission && authority.grants[`reports.scope.${source}`] !== 'workspace')),
    };
    const exportGranted = authority.grants['reports.summary.export'] === 'enabled';
    const options = { workspaceId: identity.workspaceId, page: 1, pageSize: 25 };
    if (area === 'jobs') {
      const query = jobLifecycleQuerySchema.parse({ ...aiJobSummaryInput.parse(raw), ...options, view: 'lifecycle' });
      const result = await readJobReportWithAuthorityInTransaction(trx, context, query);
      if (result.report.view !== query.view) throw new Error('Unexpected Jobs report view.');
      return { query, scope: result.scope, timezone: result.report.timezone, counts: result.report.counts,
        coverage: result.report.coverage, canExport: exportGranted && Boolean(result.exportScope) };
    }
    if (area === 'calendar') {
      const query = calendarScheduledQuerySchema.parse({ ...aiCalendarSummaryInput.parse(raw), ...options, view: 'calendar-scheduled' });
      const result = await readCalendarReportWithAuthorityInTransaction(trx, context, query);
      if (result.report.view !== query.view) throw new Error('Unexpected Calendar report view.');
      const access = exportGranted ? resolveCalendarExportAccess(context) : null;
      const dataset = query.selected === 'visits' ? 'visits' : 'busy-person-days';
      const sourceScopes = (['jobs.read', 'workorders.read'] as const).flatMap(permission => {
        const type = permission === 'jobs.read' ? 'job' : 'work_order';
        const source = resolveAuthorizedCollectionScope(context, permission);
        return source.allowed && (!query.filters.recordTypes.length || query.filters.recordTypes.includes(type))
          ? [{ type, scope: source.scope }] : [];
      });
      return { query, scope: result.scope.kind, sourceScopes, timezone: result.report.timezone, counts: result.report.counts,
        canExport: Boolean(access && canExportCalendarDataset(access, { query, dataset })) };
    }
    if (area === 'estimates') {
      const query = estimateDecisionsQuerySchema.parse({ ...aiEstimateSummaryInput.parse(raw), ...options, view: 'estimate-decisions' });
      const result = await readEstimateReportWithAuthorityInTransaction(trx, context, query);
      if (result.report.view !== query.view) throw new Error('Unexpected Estimates report view.');
      return { query, scope: result.authority.scope, archiveVisibility: result.authority.archives,
        timezone: result.report.timezone, counts: result.report.counts, canExport: exportGranted && Boolean(result.exportAccess) };
    }
    if (area === 'invoices') {
      if (signedScope !== 'workspace' || authority.grants['invoices.read'] !== 'workspace') throw new AuthorizationAccessError();
      const query = invoiceReportQuerySchema.parse({ ...aiInvoiceSummaryInput.parse(raw), ...options });
      const result = await readInvoiceReportWithAuthorityInTransaction(trx, context, query);
      const report = result.report;
      const counts = report.view === 'invoiced' ? { issued: report.issued.count, voided: report.voided.count }
        : { [report.view]: report.evidence.total };
      return { query, scope: 'workspace', timezone: report.timezone, counts,
        canExport: exportGranted && result.canExport };
    }
    const input = aiActivitySummaryInput.parse(raw);
    const query = activityReportQuerySchema.parse({ ...input, ...options, view: 'activity',
      filters: { domains: [], actions: [], ...input.filters, actors: [] } });
    const result = await readActivityReportWithAuthorityInTransaction(trx, context, query);
    const domains = result.report.includedDomains.filter(({ domain }) =>
      !query.filters.domains.length || query.filters.domains.includes(domain));
    return { query, scope: result.authority.scope, domains, timezone: result.report.timezone,
      counts: { events: result.report.total },
      canExport: exportGranted && domains.length > 0 && domains.every(({ domain }) =>
        result.exportScopes.some(scope => scope.domain === domain)) };
  });
}
