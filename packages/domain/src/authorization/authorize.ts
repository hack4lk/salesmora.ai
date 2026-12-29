import {
  authorizationContextSchema,
  authorizationRequestSchema,
  permissionIdSchema,
  policyChangeSchema,
  type AuthorizationContext,
  type AICustomerManagementGrants,
  type AIEstimateDraftGrants,
  type AIInvoiceDraftGrants,
  type AIWorkOrderDraftGrants,
  type AIJobManagementGrants,
  type AIMaterialManagementGrants,
  type AIModuleGrants,
  type AuthorizationRequest,
  type AuthorizationResource,
  type PermissionId,
  type PermissionScope,
  type ResourceKind,
  type WorkspacePolicy,
  type WorkspaceRole,
} from "@salesmora/contracts";
import { definition, grantScope, validateWorkspacePolicy } from "./policy";

export type AuthorizationDenial = { allowed: false; reason: string };
export type AuthorizedScope = {
  allowed: true;
  permission: PermissionId;
  scope: PermissionScope;
  resourceKind: ResourceKind;
  workspaceId: string;
  userId: string;
  role: WorkspaceRole;
  policyRevision: number;
  /** Report repositories must intersect these source constraints with the report scope. */
  sourceScopes?: Partial<Record<"lead" | "job", "workspace" | "assigned">>;
};
export type AuthorizationDecision = AuthorizedScope | AuthorizationDenial;
const deny = (reason: string): AuthorizationDenial => ({
  allowed: false,
  reason,
});

/** Both inputs must come from current server repositories/configuration, never browser claims. */
function access(
  input: unknown,
  permissionInput: unknown,
): AuthorizationDecision {
  const parsed = authorizationContextSchema.safeParse(input);
  const permissionResult = permissionIdSchema.safeParse(permissionInput);
  if (!parsed.success || !permissionResult.success)
    return deny("invalid-context-or-permission");
  const context = parsed.data;
  const { membership, workspaceId, userId, ownerUserId } = context;
  if (
    membership.userId !== userId ||
    membership.workspaceId !== workspaceId ||
    context.policy.workspaceId !== workspaceId
  )
    return deny("membership-mismatch");
  if ((membership.role === "owner") !== (ownerUserId === userId))
    return deny("ownership-mismatch");
  const policy = validateWorkspacePolicy(context.policy);
  if (!policy.ok) return deny("invalid-policy");
  const permission = permissionResult.data;
  const spec = definition(permission);
  if (!spec.reviewed) return deny("permission-not-reviewed");
  if (!context.enabledPermissions.includes(permission))
    return deny("feature-or-entitlement-unavailable");
  if (!spec.eligibleRoles.includes(membership.role))
    return deny("role-ceiling");
  const scope = grantScope(policy.policy, membership.role, permission);
  if (!scope) return deny("permission-denied");
  for (const dependency of spec.dependencies as readonly PermissionId[]) {
    if (
      !context.enabledPermissions.includes(dependency) ||
      !definition(dependency).reviewed
    )
      return deny("dependency-unavailable");
  }
  return {
    allowed: true,
    permission,
    scope,
    resourceKind: spec.resource,
    workspaceId,
    userId,
    role: membership.role,
    policyRevision: policy.policy.revision,
  };
}

// Issue only the Leads operations supported by the agent. Record checks still
// apply when a tool operates on a particular lead.
export function aiLeadGrants(context: AuthorizationContext) {
  const grants: Partial<Record<PermissionId, PermissionScope>> = {};
  const read = access(context, 'leads.read');
  if (!read.allowed) return grants;
  grants['leads.read'] = read.scope;
  for (const permission of [
    'leads.create', 'leads.update', 'leads.stage.update', 'leads.assign', 'leads.archive', 'leads.export',
  ] as const) {
    const decision = access(context, permission);
    if (decision.allowed) grants[permission] = decision.scope;
  }
  return grants;
}

export function aiEstimateDraftGrants(context: AuthorizationContext): AIEstimateDraftGrants {
  const read = resolveAuthorizedCollectionScope(context, 'estimates.read');
  if (!read.allowed || (read.scope !== 'workspace' && read.scope !== 'assigned_job')) return {};
  const grants: AIEstimateDraftGrants = {
    'estimates.draft.detail': read.scope,
    'estimates.revision.detail': read.scope,
    'estimates.search': read.scope,
    'estimates.history': read.scope,
    'estimates.changeOrders.detail': read.scope,
  };
  const archive = access(context, 'estimates.archive');
  if (archive.allowed) grants['estimates.archive'] = read.scope;
  if ((['estimates.send', 'estimates.decide', 'estimates.void'] as const).some(permission => access(context, permission).allowed))
    grants['estimates.action.handoff'] = read.scope;
  for (const permission of ['estimates.create', 'estimates.update'] as const) {
    const allowed = access(context, permission);
    if (allowed.allowed && (allowed.scope === 'workspace' || allowed.scope === 'assigned_job'))
      grants[permission] = read.scope === 'assigned_job' ? read.scope : allowed.scope;
  }
  const create = grants['estimates.create'];
  const update = grants['estimates.update'];
  if (create) grants['estimates.changeOrders.create'] = create;
  if (update) grants['estimates.changeOrders.update'] = update;
  if (access(context, 'estimates.send').allowed || access(context, 'estimates.decide').allowed)
    grants['estimates.changeOrders.handoff'] = read.scope;
  if (update) grants['estimates.revision.update'] = update;
  if (create && update) {
    grants['estimates.revision.draft'] = create === 'assigned_job' || update === 'assigned_job' ? 'assigned_job' : 'workspace';
  }
  return grants;
}

export function aiConnectionGrants(context: AuthorizationContext) {
  const grants = aiLeadGrants(context);
  const customerGrants: AICustomerManagementGrants = {};
  const estimateGrants = grants['leads.read'] ? aiEstimateDraftGrants(context) : {};
  const invoiceDraftGrants: AIInvoiceDraftGrants = {};
  const workOrderDraftGrants: AIWorkOrderDraftGrants = {};
  const jobManagementGrants: AIJobManagementGrants = {};
  const materialManagementGrants: AIMaterialManagementGrants = {};
  const moduleGrants: AIModuleGrants = {};
  if (grants['leads.read']) {
    for (const permission of ['intake.read', 'customers.read', 'invoices.read', 'leadCapture.read'] as const) {
      const scope = resolveAuthorizedCollectionScope(context, permission);
      if (scope.allowed && scope.scope === 'workspace') grants[permission] = 'workspace';
    }
    if (grants['intake.read'] === 'workspace' && access(context, 'intake.dismiss').allowed)
      moduleGrants['intake.dismiss'] = 'workspace';
    if (grants['customers.read']) {
      customerGrants['customers.detail'] = 'workspace';
      if (access(context, 'customers.create').allowed) customerGrants['customers.create'] = 'enabled';
      for (const permission of ['customers.update', 'customers.archive', 'customers.export'] as const) {
        if (access(context, permission).allowed) customerGrants[permission] = 'workspace';
      }
    }
    if (estimateGrants['estimates.draft.detail'])
      grants['estimates.read'] = estimateGrants['estimates.draft.detail'];
    if (grants['invoices.read'] === 'workspace') {
      invoiceDraftGrants['invoices.draft.detail'] = 'workspace';
      invoiceDraftGrants['invoices.issued.detail'] = 'workspace';
      if (estimateGrants['estimates.changeOrders.detail']) invoiceDraftGrants['invoices.changeOrders.detail'] = 'workspace';
      if ((['invoices.issue', 'invoices.send', 'invoices.paymentRecord', 'invoices.void'] as const).some(permission => access(context, permission).allowed))
        invoiceDraftGrants['invoices.action.handoff'] = 'workspace';
      if (grants['customers.read'] === 'workspace') {
        for (const permission of ['invoices.create', 'invoices.update'] as const) {
          if (access(context, permission).allowed) invoiceDraftGrants[permission] = 'workspace';
        }
        if (invoiceDraftGrants['invoices.create'] && estimateGrants['estimates.draft.detail'])
          invoiceDraftGrants['invoices.conversion.handoff'] = estimateGrants['estimates.draft.detail'];
      }
    }
    const jobs = resolveAuthorizedCollectionScope(context, 'jobs.read');
    if (jobs.allowed && (jobs.scope === 'workspace' || jobs.scope === 'assigned')) {
      grants['jobs.read'] = jobs.scope;
      jobManagementGrants['jobs.detail'] = jobs.scope;
      if (access(context, 'jobs.update').allowed) jobManagementGrants['jobs.update'] = jobs.scope;
      if (jobs.scope === 'workspace' && grants['customers.read'] === 'workspace' &&
          access(context, 'jobs.create').allowed && access(context, 'jobs.assign').allowed)
        moduleGrants['jobs.create'] = 'workspace';
      for (const permission of ['jobs.assign', 'jobs.schedule.update', 'jobs.status.update', 'jobs.complete'] as const) {
        const allowed = access(context, permission);
        if (allowed.allowed && (allowed.scope === 'workspace' || allowed.scope === 'assigned'))
          moduleGrants[permission] = jobs.scope === 'assigned' ? 'assigned' : allowed.scope;
      }
      if (access(context, 'home.access').allowed)
        grants['home.access'] = context.membership.role === 'field' ? 'assigned' : jobs.scope;
      const calendar = resolveAuthorizedCollectionScope(context, 'calendar.read');
      if (calendar.allowed && (calendar.scope === 'workspace' || calendar.scope === 'own_assigned')) {
        grants['calendar.read'] = calendar.scope;
        moduleGrants['calendar.field.detail'] = calendar.scope;
        if (access(context, 'jobs.schedule.update').allowed || access(context, 'workorders.schedule.update').allowed)
          moduleGrants['calendar.field.schedule'] = calendar.scope;
        moduleGrants['calendar.visits.detail'] = 'enabled';
      }
    }
    const workOrders = resolveAuthorizedCollectionScope(context, 'workorders.read');
    if (workOrders.allowed && (workOrders.scope === 'workspace' || workOrders.scope === 'assigned_job')) {
      grants['workorders.read'] = workOrders.scope;
      workOrderDraftGrants['workorders.operational.detail'] = workOrders.scope;
      for (const permission of ['workorders.issue', 'workorders.progress', 'workorders.complete', 'workorders.schedule.update'] as const) {
        const allowed = access(context, permission);
        if (allowed.allowed && (allowed.scope === 'workspace' || allowed.scope === 'assigned_job'))
          moduleGrants[permission] = workOrders.scope === 'assigned_job' ? 'assigned_job' : allowed.scope;
      }
      if (workOrders.scope === 'workspace' && access(context, 'workorders.update').allowed)
        moduleGrants['workorders.assign'] = 'workspace';
    }
    if (grants['workorders.read'] === 'workspace') {
      workOrderDraftGrants['workorders.draft.detail'] = 'workspace';
      if (grants['jobs.read'] && access(context, 'workorders.create').allowed) workOrderDraftGrants['workorders.create'] = 'enabled';
      if (access(context, 'workorders.update').allowed) workOrderDraftGrants['workorders.update'] = 'workspace';
    }
    for (const permission of ['materials.read', 'workflows.read', 'integrations.read', 'settings.business.read'] as const) {
      const decision = access(context, permission);
      if (decision.allowed && decision.scope === 'enabled') grants[permission] = decision.scope;
    }
    if (grants['materials.read'] === 'enabled') {
      materialManagementGrants['materials.detail'] = 'enabled';
      if (access(context, 'materials.manage').allowed) materialManagementGrants['materials.manage'] = 'enabled';
    }
    if (grants['integrations.read'] === 'enabled') moduleGrants['integrations.setup.detail'] = 'enabled';
    if (grants['workflows.read'] === 'enabled') {
      moduleGrants['workflows.detail'] = 'enabled';
      if (access(context, 'workflows.manage').allowed) moduleGrants['workflows.pause'] = 'enabled';
    }
    if (grants['settings.business.read'] === 'enabled') {
      moduleGrants['settings.services.detail'] = 'enabled';
      if (access(context, 'settings.business.update').allowed) moduleGrants['settings.services.manage'] = 'enabled';
    }
    if (grants['leadCapture.read'] === 'workspace') {
      moduleGrants['leadCapture.draft.detail'] = 'workspace';
      if (access(context, 'leadCapture.create').allowed) moduleGrants['leadCapture.create'] = 'enabled';
      if (access(context, 'leadCapture.update').allowed) moduleGrants['leadCapture.update'] = 'workspace';
    }
    const reports = resolveAuthorizedCollectionScope(context, 'reports.read');
    if (reports.allowed && reports.sourceScopes?.lead) {
      grants['reports.read'] = reports.sourceScopes.lead;
      moduleGrants['reports.leads.intake.detail'] = 'enabled';
      const leadExport = grants['leads.export'];
      if ((leadExport === 'workspace' || leadExport === 'assigned') && access(context, 'reports.export').allowed) {
        moduleGrants['reports.leads.export'] = reports.scope === 'assigned' || reports.sourceScopes.lead === 'assigned' || leadExport === 'assigned'
          ? 'assigned' : 'workspace';
      }
    }
    if (grants['workflows.read']) {
      moduleGrants['workflows.configuration'] = 'enabled';
      if (access(context, 'workflows.publish').allowed) moduleGrants['workflows.publish.handoff'] = 'enabled';
      if (access(context, 'workflows.manage').allowed) {
        moduleGrants['workflows.resume.handoff'] = 'enabled';
        moduleGrants['workflows.run.handoff'] = 'enabled';
      }
    }
    if (grants['leadCapture.read']) {
      moduleGrants['leadCapture.published.detail'] = 'enabled';
      if (moduleGrants['leadCapture.update']) {
        moduleGrants['leadCapture.revision.draft'] = 'enabled';
        moduleGrants['leadCapture.gmail.handoff'] = 'enabled';
      }
      if (access(context, 'leadCapture.activate').allowed) moduleGrants['leadCapture.publish.handoff'] = 'enabled';
      if (access(context, 'leadCapture.pause').allowed) moduleGrants['leadCapture.pause.handoff'] = 'enabled';
    }
    if (grants['integrations.read']) moduleGrants['integrations.providers.detail'] = 'enabled';
    if (grants['settings.business.read']) moduleGrants['settings.defaults.detail'] = 'enabled';
    if (grants['materials.read']) {
      const price = access(context, 'workorders.view_prices');
      if (price.allowed && price.scope === 'workspace')
        moduleGrants['materials.price.detail'] = 'enabled';
      if (materialManagementGrants['materials.manage']) moduleGrants['materials.export.handoff'] = 'enabled';
    }
    if (reports.allowed && (reports.scope === 'workspace' || reports.scope === 'assigned')) {
      moduleGrants['reports.operations.scope'] = reports.scope;
      moduleGrants['reports.activity.summary'] = 'enabled';
      if (reports.sourceScopes?.job) moduleGrants['reports.jobs.summary'] = 'enabled';
      if (grants['calendar.read'] && (grants['jobs.read'] || grants['workorders.read']))
        moduleGrants['reports.calendar.summary'] = 'enabled';
      if (grants['estimates.read']) moduleGrants['reports.estimates.summary'] = 'enabled';
    }
    if (resolveInvoiceReportScope(context).allowed) {
      moduleGrants['reports.invoices.summary'] = 'enabled';
      moduleGrants['reports.operations.scope'] ??= 'workspace';
    }
    const leadReadScope = grants['leads.read'] === 'assigned' ? 'assigned' : 'workspace';
    if (moduleGrants['reports.operations.scope']) {
      moduleGrants['reports.scope.leads.read'] = leadReadScope;
      moduleGrants['reports.scope.customers.read'] = grants['customers.read'] === 'workspace' ? 'workspace' : undefined;
      moduleGrants['reports.scope.invoices.read'] = grants['invoices.read'] === 'workspace' ? 'workspace' : undefined;
      moduleGrants['reports.scope.leads.archive'] = grants['leads.archive'] === 'workspace' || grants['leads.archive'] === 'assigned'
        ? grants['leads.archive'] : undefined;
      const estimateArchive = access(context, 'estimates.archive');
      if (estimateArchive.allowed && (estimateArchive.scope === 'workspace' || estimateArchive.scope === 'assigned_job'))
        moduleGrants['reports.scope.estimates.archive'] = estimateArchive.scope;
      if (customerGrants['customers.archive']) moduleGrants['reports.scope.customers.archive'] = 'workspace';
      if (jobs.allowed && (jobs.scope === 'workspace' || jobs.scope === 'assigned'))
        moduleGrants['reports.scope.jobs.read'] = jobs.scope;
      if (grants['calendar.read'] === 'workspace' || grants['calendar.read'] === 'own_assigned')
        moduleGrants['reports.scope.calendar.read'] = grants['calendar.read'];
      if (grants['estimates.read'] === 'workspace' || grants['estimates.read'] === 'assigned_job')
        moduleGrants['reports.scope.estimates.read'] = grants['estimates.read'];
      if (workOrders.allowed && (workOrders.scope === 'workspace' || workOrders.scope === 'assigned_job'))
        moduleGrants['reports.scope.workorders.read'] = workOrders.scope;
      if (access(context, 'reports.export').allowed) moduleGrants['reports.summary.export'] = 'enabled';
    }
    if (access(context, 'home.access').allowed) {
      const homeScope = context.membership.role === 'field' ? 'assigned' : 'workspace';
      if (jobs.allowed && (jobs.scope === 'workspace' || jobs.scope === 'assigned')) {
        moduleGrants['home.jobs.summary'] = homeScope === 'assigned' ? 'assigned' : jobs.scope;
        moduleGrants['home.activity.jobs'] = moduleGrants['home.jobs.summary'];
      }
      moduleGrants['home.activity.detail'] = homeScope;
      moduleGrants['home.activity.leads'] = homeScope === 'assigned' ? 'assigned' : leadReadScope;
      if (grants['leads.archive'] === 'workspace') moduleGrants['home.activity.leadArchive'] = 'workspace';
    }
    if (grants['intake.read'] === 'workspace' && access(context, 'home.access').allowed)
      moduleGrants['home.intake.detail'] = 'enabled';
  }
  return Object.assign(grants, customerGrants, estimateGrants, invoiceDraftGrants, workOrderDraftGrants, jobManagementGrants, materialManagementGrants, moduleGrants);
}

/** Produces a mandatory query constraint, never a boolean permission to read all records. */
export function resolveAuthorizedCollectionScope(
  context: unknown,
  permission: unknown,
): AuthorizationDecision {
  const result = access(context, permission);
  if (!result.allowed) return result;
  if (definition(result.permission).mode !== "collection")
    return deny("not-a-collection-permission");
  if (result.permission === "reports.read") {
    const sourceScopes: NonNullable<AuthorizedScope["sourceScopes"]> = {};
    for (const [kind, permission] of [
      ["lead", "leads.read"],
      ["job", "jobs.read"],
    ] as const) {
      const source = access(context, permission);
      if (
        source.allowed &&
        (source.scope === "workspace" || source.scope === "assigned")
      ) {
        sourceScopes[kind] =
          result.scope === "assigned" || source.scope === "assigned"
            ? "assigned"
            : "workspace";
      }
    }
    if (!Object.keys(sourceScopes).length)
      return deny("no-authorized-report-sources");
    return { ...result, sourceScopes };
  }
  return result;
}

/** Invoice reports require workspace-wide report and invoice access, not Lead or Job access. */
export function resolveInvoiceReportScope(context: unknown): AuthorizationDecision {
  const report = access(context, "reports.read");
  if (!report.allowed) return report;
  if (report.scope !== "workspace") return deny("workspace-report-scope-required");
  const invoices = resolveAuthorizedCollectionScope(context, "invoices.read");
  if (!invoices.allowed) return invoices;
  if (invoices.scope !== "workspace") return deny("workspace-invoice-scope-required");
  return report;
}

function assignedJob(
  userId: string,
  job: Extract<AuthorizationResource, { kind: "job" }>,
): boolean {
  return job.ownerId === userId || job.teamUserIds.includes(userId);
}
function resourceMatches(
  context: AuthorizationContext,
  result: AuthorizedScope,
  resource: AuthorizationResource,
): boolean {
  if (
    resource.workspaceId !== result.workspaceId ||
    resource.kind !== result.resourceKind
  )
    return false;
  // Validate nested relationship tenant even when the outer grant is workspace-wide.
  if (
    resource.kind === "estimate" ||
    resource.kind === "work_order" ||
    resource.kind === "calendar"
  ) {
    if (resource.job && resource.job.workspaceId !== result.workspaceId)
      return false;
  }
  if (
    resource.kind === "customer" &&
    resource.related.some((record) => record.workspaceId !== result.workspaceId)
  )
    return false;
  if (result.scope === "workspace") return true;
  if (resource.kind === "lead" && result.scope === "assigned")
    return resource.ownerId === result.userId;
  if (resource.kind === "job" && result.scope === "assigned")
    return assignedJob(result.userId, resource);
  if (
    resource.kind === "work_order" &&
    result.scope === "assigned_job" &&
    resource.assigneeIds?.includes(result.userId)
  )
    return true;
  if (
    (resource.kind === "estimate" || resource.kind === "work_order") &&
    result.scope === "assigned_job"
  ) {
    return (
      !!resource.job &&
      assignedJob(result.userId, resource.job) &&
      authorize(context, { permission: "jobs.read", resource: resource.job })
        .allowed
    );
  }
  if (resource.kind === "calendar" && result.scope === "own_assigned") {
    return (
      resource.userId === result.userId ||
      (!!resource.job &&
        assignedJob(result.userId, resource.job) &&
        authorize(context, { permission: "jobs.read", resource: resource.job })
          .allowed)
    );
  }
  if (resource.kind === "customer" && result.scope === "related_assigned") {
    return resource.related.some((record) => {
      const assigned =
        record.kind === "lead"
          ? record.ownerId === result.userId
          : assignedJob(result.userId, record);
      return (
        assigned &&
        authorize(context, {
          permission: record.kind === "lead" ? "leads.read" : "jobs.read",
          resource: record,
        }).allowed
      );
    });
  }
  return false;
}

const ordinaryLeadFields = new Set([
  "customerId",
  "name",
  "email",
  "phone",
  "service",
  "address",
  "postalCode",
  "details",
  "notes",
  "source",
]);
function checkTarget(
  context: AuthorizationContext,
  request: AuthorizationRequest,
): boolean {
  const { permission, targetMembership: target, targetRole } = request;
  const role = context.membership.role;
  if (permission === "team.invite")
    return (
      !!targetRole &&
      targetRole !== "owner" &&
      (role === "owner" || (role === "admin" && targetRole !== "admin"))
    );
  if (permission !== "team.role.assign" && permission !== "team.remove")
    return true;
  if (
    !target ||
    target.workspaceId !== context.workspaceId ||
    target.role === "owner" ||
    target.userId === context.ownerUserId ||
    target.userId === context.userId
  )
    return false;
  if (role !== "owner" && (role !== "admin" || target.role === "admin"))
    return false;
  return (
    permission === "team.remove" ||
    (!!targetRole &&
      targetRole !== "owner" &&
      (role === "owner" || targetRole !== "admin"))
  );
}

/** Action/record access only. Lifecycle, payload field schemas, quotas, and transactions remain domain-use-case responsibilities. */
export function authorize(
  contextInput: unknown,
  requestInput: unknown,
  options?: { workOrdersAssignedOnly: boolean },
): AuthorizationDecision {
  const parsed = authorizationRequestSchema.safeParse(requestInput);
  if (!parsed.success) return deny("invalid-request");
  const request = parsed.data;
  const current = access(contextInput, request.permission);
  if (!current.allowed) return current;
  // Narrow the record check without changing the live policy or the parent Job grant.
  const result: AuthorizedScope = options?.workOrdersAssignedOnly && request.permission === 'workorders.read'
    && current.scope === 'workspace' ? { ...current, scope: 'assigned_job' } : current;
  const context = authorizationContextSchema.parse(contextInput);
  const spec = definition(request.permission);
  if (!checkTarget(context, request)) return deny("target-role-denied");
  if (
    request.permission === "jobs.schedule.update" &&
    context.membership.role === "field" &&
    (request.resource?.kind !== "job" ||
      request.resource.ownerId !== context.userId)
  )
    return deny("primary-job-owner-required");
  if (request.permission === "workorders.schedule.update" && context.membership.role === "field" &&
      (request.resource?.kind !== "work_order" || request.resource.primaryAssigneeId !== context.userId)) {
    return deny("primary-work-order-assignee-required");
  }
  if (
    request.permission === "customers.related.read" &&
    context.membership.role === "field" &&
    request.resource?.kind === "customer"
  ) {
    const assigned = request.resource.related.some(
      (record) =>
        (record.kind === "lead"
          ? record.ownerId === context.userId
          : assignedJob(context.userId, record)) &&
        authorize(context, {
          permission: record.kind === "lead" ? "leads.read" : "jobs.read",
          resource: record,
        }).allowed,
    );
    if (!assigned) return deny("field-related-assignment-required");
  }
  if (request.permission === "leads.update") {
    if (
      !request.fields?.length ||
      request.fields.some((field) => !ordinaryLeadFields.has(field))
    )
      return deny("forbidden-fields");
    if (
      request.fields.includes("customerId") &&
      (!access(contextInput, "customers.read").allowed ||
        !access(contextInput, "customers.update").allowed)
    )
      return deny("customer-link-permission-required");
  } else if (request.fields !== undefined) {
    // Do not imply generic field authorization for future schemas.
    return deny("unsupported-field-check");
  }
  if (request.resource) {
    if (!resourceMatches(context, result, request.resource))
      return deny("record-scope-denied");
  } else if (
    spec.mode === "record" ||
    spec.mode === "collection" ||
    result.scope !== "enabled"
  ) {
    return deny("resource-required");
  }
  // A create-only customized policy may not silently choose another assignee.
  if (
    request.permission === "leads.create" &&
    !access(context, "leads.assign").allowed
  )
    return deny("create-assignment-rule-unreviewed");
  return result;
}

export type PolicyChangeDecision =
  | { allowed: true; policy: WorkspacePolicy }
  | AuthorizationDenial;
/** Validates a proposed save; the adapter must atomically compare/lock current revision and write audit+policy. */
export function authorizePolicyChange(
  contextInput: unknown,
  changeInput: unknown,
): PolicyChangeDecision {
  const authority = access(contextInput, "permissions.manage");
  if (!authority.allowed) return authority;
  const parsed = policyChangeSchema.safeParse(changeInput);
  if (!parsed.success) return deny("invalid-policy-change");
  const { policy, expectedRevision } = parsed.data;
  if (policy.workspaceId !== authority.workspaceId)
    return deny("policy-workspace-mismatch");
  if (
    expectedRevision !== authority.policyRevision ||
    policy.revision !== expectedRevision + 1
  )
    return deny("stale-policy-revision");
  const validated = validateWorkspacePolicy(policy);
  return validated.ok
    ? { allowed: true, policy: validated.policy }
    : deny(validated.reason);
}
