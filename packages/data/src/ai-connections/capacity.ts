import { aiApplicationSchema, type AIApplication } from '@salesmora/contracts';
import type { Knex } from 'knex';
import { effectiveWorkspacePlan, getWorkspacePlan } from '@salesmora/domain';
import {
  AuthorizationAccessError,
  WorkspaceSuspendedError,
  type WorkspaceIdentity,
} from '../authorization/store';
import { PlanCapacityError } from '../billing/entitlements';

export type { AIApplication } from '@salesmora/contracts';
type Grant = { kind: 'connect' | 'prepare' } | { kind: 'renew' | 'exchange'; connectionId: string };
type Connection = { pending: boolean; id: string };

// Match findWorkspaceRecord's active workspace before checking AI eligibility.
// A disabled account must never fall through to a different membership.
export function currentAIWorkspaceId(db: Knex, userId: string) {
  return db('workspaceMemberships as membership')
    .join('workspaces as workspace', 'workspace.id', 'membership.workspaceId')
    .where('membership.userId', userId)
    .whereNull('workspace.deletionRequestedAt')
    .whereNull('workspace.suspendedAt')
    .orderBy(['workspace.createdAt', 'workspace.id'])
    .select('workspace.id')
    .limit(1);
}

/**
 * Call with a server-authenticated identity and verified application in the final grant
 * transaction. Roll back the transaction if issuing credentials fails. Never call on tool reads.
 */
export async function admitAIConnection(
  trx: Knex.Transaction,
  { workspaceId, userId }: WorkspaceIdentity,
  application: AIApplication,
  grant: Grant,
): Promise<{ id: string; created: boolean }> {
  if (!trx.isTransaction || !aiApplicationSchema.safeParse(application).success) {
    throw new AuthorizationAccessError();
  }
  // Use the same lock as subscription reconciliation. Read capacity in a subsequent
  // statement so a waiter sees the preceding transaction's committed plan and slots.
  const workspace = await trx('workspaces')
    .where({ id: workspaceId })
    .modify((query) => {
      if (grant.kind === 'prepare') query.whereIn('id', currentAIWorkspaceId(trx, userId));
    })
    .whereNull('deletionRequestedAt')
    .forUpdate()
    .first('suspendedAt', 'planOverride', 'planOverrideEndsAt');
  if (!workspace) throw new AuthorizationAccessError();
  if (workspace.suspendedAt) throw new WorkspaceSuspendedError();

  const member = await trx('workspaceMemberships as m')
    .join('users as u', 'u.id', 'm.userId')
    .leftJoin('workspaceSubscriptions as s', 's.workspaceId', 'm.workspaceId')
    .where({ 'm.workspaceId': workspaceId, 'm.userId': userId, 'm.aiConnectionsEnabled': true })
    .whereNull('u.deletionRequestedAt')
    .whereNull('u.suspendedAt')
    .first('s.plan', 's.status', 's.paidThrough', 's.recoveryUntil', trx.raw('statement_timestamp() AS now'));
  if (!member) throw new AuthorizationAccessError();
  const effective = effectiveWorkspacePlan(member, workspace, member.now);
  const limit = getWorkspacePlan(effective.plan).limits.aiConnections;
  if (limit === 0) throw new PlanCapacityError('aiConnections', 0);

  // Fetch the requested reference and the active count in one round trip.
  // Anchor on a singleton so a missing reference still returns the count.
  const count = trx('aiConnections').where({ workspaceId, pending: false }).count('*');
  const slot = await trx
    .from(trx.raw('(SELECT 1) AS anchor'))
    .leftJoin('aiConnections as c', function () {
      this.onVal('c.workspaceId', workspaceId)
        .andOnVal('c.userId', userId)
        .andOnVal('c.application', application);
    })
    .first<Connection & { used: string }>(
      'c.id',
      'c.pending',
      limit === null ? trx.raw('0 AS used') : trx.raw('(?) AS used', [count]),
    );
  if (!slot) throw new AuthorizationAccessError();
  if ((grant.kind === 'renew' || grant.kind === 'exchange') && (!slot.id || slot.id !== grant.connectionId))
    throw new AuthorizationAccessError();
  let existing = slot.id;
  if (limit !== null && Number(slot.used) > limit) {
    // A temporary Premium override may have ended since the previous grant.
    if (grant.kind !== 'connect' && grant.kind !== 'prepare') throw new AuthorizationAccessError();
    await trx('aiConnections').where({ workspaceId }).delete();
    existing = '';
  } else if (existing && !slot.pending) {
    return { id: existing, created: false };
  } else if (grant.kind === 'renew') {
    throw new AuthorizationAccessError();
  } else if (limit !== null && Number(slot.used) >= limit) {
    throw new PlanCapacityError('aiConnections', limit);
  }
  if (existing) {
    if (grant.kind !== 'prepare')
      await trx('aiConnections').where({ id: existing }).update({ pending: false });
    return { id: existing, created: false };
  }
  if (grant.kind !== 'connect' && grant.kind !== 'prepare') throw new AuthorizationAccessError();
  const [row] = await trx('aiConnections')
    .insert({ workspaceId, userId, application, pending: grant.kind === 'prepare' })
    .returning('id');
  return { id: row.id, created: true };
}
