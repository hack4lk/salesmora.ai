import 'server-only';
import { authorize, canViewGantt, resolveAuthorizedCollectionScope, resolveInvoiceReportScope } from '@salesmora/domain';
import { isFeatureFlagEnabled, loadWorkspaceAuthorization, withWorkspaceAuthorization, workspaceAuthoritySnapshot, workspaceBillingEnabled, type Knex } from '@salesmora/data';
import { type AuthorizationContext, type PermissionId } from '@salesmora/contracts';
import { database, findWorkspaceRecord } from '../workspaces/store';
import { configuredEstimateSharingAvailable } from '../estimates/sharing-availability';

function localInvoiceAppAvailable() {
  const origin = process.env.BETTER_AUTH_URL;
  if (process.env.NODE_ENV !== 'development' || process.env.INVOICE_APP_ENABLED !== 'true' ||
      !origin || !URL.canParse(origin)) return false;
  const url = new URL(origin);
  return ['http:', 'https:'].includes(url.protocol) &&
    ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname) &&
    !url.username && !url.password && url.pathname === '/' && !url.search && !url.hash;
}

function deployedApplicationAvailable(enabled: string | undefined) {
  const origin = process.env.BETTER_AUTH_URL;
  if (enabled !== 'true' || process.env.NODE_ENV !== 'production' ||
      !['staging', 'production'].includes(process.env.RAILWAY_ENVIRONMENT_NAME ?? '') || !origin || !URL.canParse(origin)) return false;
  const url = new URL(origin);
  return url.protocol === 'https:' && !['localhost', '127.0.0.1', '[::1]'].includes(url.hostname) &&
    !url.username && !url.password && url.pathname === '/' && !url.search && !url.hash;
}

const invoiceAppAvailable = localInvoiceAppAvailable() || deployedApplicationAvailable(process.env.INVOICE_APP_ENABLED);
const reportsAppAvailable = process.env.NODE_ENV === 'development' ||
  deployedApplicationAvailable(process.env.REPORTS_APP_ENABLED);

// Server-owned implemented surface. Future modules stay disabled even if saved templates grant them.
export const enabledPermissions: readonly PermissionId[] = ['customers.email.send', 'workflows.publish', 'workflows.read', 'workflows.manage', 'intake.read', 'intake.update', 'intake.approve', 'intake.dismiss', 'leadCapture.pause', 'leadCapture.archive', 'leadCapture.activate', 'leadCapture.read', 'leadCapture.create', 'leadCapture.update', 'calendar.read', 'materials.read', 'materials.propose', 'materials.manage', 'workorders.read', 'workorders.view_prices', 'workorders.view_costs', 'workorders.create', 'workorders.update', 'workorders.schedule.update', 'workorders.issue', 'workorders.progress', 'workorders.complete', 'workorders.reopen', 'workorders.cancel', 'workorders.archive', 'workorders.delete', 'workorders.export', 'jobs.read', 'jobs.create', 'jobs.update', 'jobs.assign', 'jobs.status.update', 'jobs.progress.create', 'jobs.complete', 'jobs.cancel', 'jobs.reopen', 'jobs.schedule.update', 'customers.read', 'customers.related.read', 'customers.create', 'customers.update', 'customers.archive', 'customers.delete', 'customers.export', 'workspace.delete', 'home.access', 'assistant.use', 'leads.read', 'leads.update', 'leads.stage.update', 'leads.archive', 'leads.delete', 'leads.export', 'leads.create', 'leads.assign', 'estimates.read', 'estimates.create', 'estimates.update', 'estimates.delete', 'estimates.void', 'estimates.decide', 'estimates.archive', 'estimates.export', ...(configuredEstimateSharingAvailable() ? ['estimates.send'] as const : []), ...(invoiceAppAvailable ? ['invoices.read', 'invoices.create', 'invoices.update', 'invoices.issue', 'invoices.send', 'invoices.paymentRecord', 'invoices.void', 'invoices.decide', 'invoices.export'] as const : []), 'team.invite', 'integrations.read', 'integrations.manage', 'permissions.read', 'permissions.manage', 'settings.business.read', 'settings.business.update', ...(reportsAppAvailable ? ['reports.read', 'reports.export', 'reports.financial.read', 'jobs.export'] as const : []), ...(workspaceBillingEnabled() ? ['billing.read', 'billing.manage'] as const : [])];
export async function permissionsForWorkspace(workspaceId: string, db = database()) {
  if (!configuredEstimateSharingAvailable()) return enabledPermissions;
  const allowed = await isFeatureFlagEnabled(database(), 'estimate.sharing.enabled', workspaceId,
    isTransaction(db) ? db : undefined);
  return allowed ? enabledPermissions : enabledPermissions.filter(permission => permission !== 'estimates.send');
}
function isTransaction(db: Knex): db is Knex.Transaction { return db.isTransaction === true; }
export async function workspaceAuthorization(userId: string, workspaceId: string) {
  const db = database();
  return loadWorkspaceAuthorization(db, { userId, workspaceId }, await permissionsForWorkspace(workspaceId));
}
export async function authorizedWorkspace<T>(userId: string, workspaceId: string, write: boolean,
  use: Parameters<typeof withWorkspaceAuthorization<T>>[4], db: Knex = database(),
  options?: { reuseNestedAuthority: true }) {
  const held = workspaceAuthoritySnapshot(db, { userId, workspaceId });
  return withWorkspaceAuthorization(db, { userId, workspaceId }, held?.enabledPermissions ?? await permissionsForWorkspace(workspaceId, db), write, use, options);
}
export function workspaceCapabilities(context: AuthorizationContext) {
  return {
    jobNotifications: ['owner', 'admin'].includes(context.membership.role) && authorize(context, { permission: 'settings.business.read' }).allowed,
    billing: authorize(context, {permission:'billing.read'}).allowed || authorize(context, {permission:'billing.manage'}).allowed,
    readWorkflows: authorize(context, { permission: 'workflows.read' }).allowed,
    readIntegrations: authorize(context, { permission: 'integrations.read' }).allowed,
    home: authorize(context, { permission: 'home.access' }).allowed,
    assistant: authorize(context, { permission: 'assistant.use' }).allowed,
    readCalendar: resolveAuthorizedCollectionScope(context, 'calendar.read').allowed,
    readGantt: canViewGantt(context),
    readJobs: resolveAuthorizedCollectionScope(context, 'jobs.read').allowed,
    readCustomers: resolveAuthorizedCollectionScope(context, 'customers.read').allowed,
    readCaptureSources: resolveAuthorizedCollectionScope(context, 'leadCapture.read').allowed,
    readIntake: resolveAuthorizedCollectionScope(context, 'intake.read').allowed,
    readLeads: resolveAuthorizedCollectionScope(context, 'leads.read').allowed,
    readEstimates: resolveAuthorizedCollectionScope(context, 'estimates.read').allowed,
    readWorkOrders: resolveAuthorizedCollectionScope(context, 'workorders.read').allowed,
    // The catalog page is for people who manage it or propose items; everyone else reaches it through the work-order picker.
    materials: authorize(context, { permission: 'materials.manage' }).allowed || authorize(context, { permission: 'materials.propose' }).allowed,
    createLead: authorize(context, { permission: 'leads.create' }).allowed,
    inviteField: authorize(context, { permission: 'team.invite', targetRole: 'field' }).allowed,
    permissions: authorize(context, { permission: 'permissions.read' }).allowed,
    settings: authorize(context, { permission: 'settings.business.read' }).allowed || authorize(context, { permission: 'permissions.read' }).allowed,
    leadSettings: authorize(context, { permission: 'settings.business.read' }).allowed,
    estimateBusinessSettings: authorize(context, { permission: 'settings.business.read' }).allowed,
  };
}
/** Navigation presentation only; routes and actions reauthorize independently. */
export async function workspaceNavigationPages(context: AuthorizationContext) {
  const capabilities = workspaceCapabilities(context);
  const invoiceRead = resolveAuthorizedCollectionScope(context, 'invoices.read');
  const defaultWorkspace = invoiceRead.allowed && invoiceRead.scope === 'workspace'
    ? await findWorkspaceRecord(context.userId)
    : undefined;
  const reports = resolveAuthorizedCollectionScope(context, 'reports.read').allowed || resolveInvoiceReportScope(context).allowed;
  return ['ai-connections' as const, ...(capabilities.readIntake ? ['intake' as const] : []), ...(capabilities.readCaptureSources ? ['campaigns' as const] : []), ...(capabilities.home ? ['home' as const] : []), ...(capabilities.readWorkflows ? ['workflows' as const] : []), ...(capabilities.readLeads ? ['leads' as const] : []), ...(capabilities.readCalendar ? ['calendar' as const] : []), ...(capabilities.readJobs ? ['jobs' as const] : []), ...(capabilities.readWorkOrders ? ['work-orders' as const] : []), ...(capabilities.materials ? ['materials' as const] : []), ...(capabilities.readCustomers ? ['customers' as const] : []), ...(capabilities.readEstimates ? ['estimates' as const] : []), ...(defaultWorkspace?.id === context.workspaceId && !defaultWorkspace.suspendedAt ? ['invoices' as const] : []), ...(capabilities.estimateBusinessSettings ? ['estimate-settings' as const] : []), ...(capabilities.leadSettings ? ['lead-settings' as const, 'service-settings' as const, 'team-settings' as const] : []), ...(reports ? ['reports' as const] : []), ...(capabilities.readIntegrations ? ['integrations' as const] : []), ...((capabilities.settings || capabilities.billing) ? ['settings' as const] : [])];
}
