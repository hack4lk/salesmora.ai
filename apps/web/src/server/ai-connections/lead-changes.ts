import 'server-only';
import type { AIReadAuthority, AILeadChange, AILeadChangeName, PermissionId } from '@salesmora/contracts';
import { aiLeadGrants } from '@salesmora/domain';
import {
  type Knex,
  withCurrentWorkspaceMutation,
  AuthorizationAccessError,
  assignLeadInTransaction,
  patchLeadInTransaction,
  moveLeadStageInTransaction,
  setLeadArchivedInTransaction,
  PlanCapacityError,
  LeadAssignmentConflictError,
  LeadEditConflictError,
  LeadSourceLockedError,
  LeadArchiveConflictError,
  LeadStageConflictError,
} from '@salesmora/data';
import { createLeadInTransaction, LeadAccessError, LeadOwnerError, LeadConflictError } from '../leads/store';

const required = {
  create_lead: ['leads.create', 'leads.assign'],
  update_lead: ['leads.update'],
  assign_lead: ['leads.assign'],
  change_lead_stage: ['leads.stage.update'],
  archive_lead: ['leads.archive'],
  restore_lead: ['leads.archive'],
} as const;

export function canChangeLead(
  authority: AIReadAuthority,
  name: AILeadChangeName,
  enabled: readonly PermissionId[],
) {
  const grants = authority.grants;
  return (
    enabled.includes('leads.read') &&
    !!grants['leads.read'] &&
    required[name].every((permission) => enabled.includes(permission) && !!grants[permission])
  );
}

export function changeAILead(
  db: Knex,
  authority: AIReadAuthority,
  change: AILeadChange,
  enabled: readonly PermissionId[],
) {
  if (!canChangeLead(authority, change.name, enabled)) throw new AuthorizationAccessError();
  const { workspace: workspaceId, sub: userId, grants } = authority;
  return withCurrentWorkspaceMutation<
    { id: string; created: boolean } | { version: number; archived?: boolean }
  >(db, { workspaceId, userId }, enabled, async (trx, context) => {
    // Never let a promotion broaden a still-assigned token. Native operations
    // scope and lock the record under the current policy before applying changes.
    const current = aiLeadGrants(context);
    for (const permission of ['leads.read', ...required[change.name]] as const) {
      if (!current[permission] || (grants[permission] === 'assigned' && current[permission] !== 'assigned'))
        throw new AuthorizationAccessError();
    }
    switch (change.name) {
      case 'create_lead':
        return createLeadInTransaction(
          trx,
          context,
          userId,
          workspaceId,
          change.args.submissionId,
          change.args.lead,
        );
      case 'update_lead':
        return patchLeadInTransaction(trx, context, { workspaceId, ...change.args });
      case 'assign_lead':
        return assignLeadInTransaction(trx, context, { workspaceId, ...change.args });
      case 'change_lead_stage':
        return moveLeadStageInTransaction(trx, context, { workspaceId, ...change.args });
      case 'archive_lead':
      case 'restore_lead':
        return setLeadArchivedInTransaction(
          trx,
          context,
          { workspaceId, ...change.args },
          change.name === 'archive_lead',
        );
    }
  });
}

export function changeFailure(error: unknown) {
  if (error instanceof PlanCapacityError) return 'The workspace has reached its lead limit.';
  if (error instanceof LeadAccessError || error instanceof AuthorizationAccessError)
    return 'This change is unavailable for your current access. Permission changes may take up to 15 minutes.';
  if (error instanceof LeadSourceLockedError)
    return 'SalesMora manages the source of this lead. Leave source unchanged.';
  if (error instanceof LeadOwnerError || error instanceof LeadAssignmentConflictError)
    return 'Check the current lead version and eligible assignees before assigning. Do not retry automatically.';
  if (
    error instanceof LeadConflictError ||
    error instanceof LeadEditConflictError ||
    error instanceof LeadStageConflictError ||
    error instanceof LeadArchiveConflictError
  )
    return 'The lead or submission conflicts with a previous change. Review the current record before continuing. Do not retry automatically.';
  return 'Unable to confirm this change. Check SalesMora before trying again.';
}
