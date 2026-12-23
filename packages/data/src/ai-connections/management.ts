import type { Knex } from 'knex';
import { currentAIWorkspaceId } from './capacity';
import {
  aiConnectionsSchema,
  type AIApplication,
  type AIConnectionChange,
  type AIConnections,
  type PermissionId,
  type WorkspaceRole,
} from '@salesmora/contracts';
import { effectiveWorkspacePlan, getWorkspacePlan } from '@salesmora/domain';
import {
  AuthorizationAccessError,
  withCurrentWorkspaceMutation,
  withCurrentWorkspaceRead,
  type WorkspaceIdentity,
} from '../authorization/store';

const canManage = (role: WorkspaceRole) => role === 'owner' || role === 'admin';
type Member = AIConnections['members'][number];

export async function aiConsentWorkspace(db: Knex, userId: string, application: AIApplication) {
  const row = await db('workspaceMemberships as m')
    .join('workspaces as w', 'w.id', 'm.workspaceId')
    .leftJoin('workspaceSubscriptions as s', 's.workspaceId', 'w.id')
    .leftJoin('aiConnections as c', function () {
      this.on('c.workspaceId', 'w.id')
        .andOn('c.userId', 'm.userId')
        .andOnVal('c.application', application)
        .andOnVal('c.pending', false);
    })
    .where({ 'm.userId': userId, 'm.aiConnectionsEnabled': true })
    .whereIn('m.workspaceId', currentAIWorkspaceId(db, userId))
    .first(
      'w.id',
      'w.businessName as name',
      'w.planOverride',
      'w.planOverrideEndsAt',
      's.plan',
      's.status',
      's.paidThrough',
      's.recoveryUntil',
      'c.id as connectionId',
      db.raw('statement_timestamp() AS now'),
      db('aiConnections')
        .where('workspaceId', db.ref('w.id'))
        .where({ pending: false })
        .count('*')
        .as('used'),
    );
  if (!row) return;
  const { plan } = effectiveWorkspacePlan(row, row, row.now);
  const limit = getWorkspacePlan(plan).limits.aiConnections;
  if (limit !== null && (limit === 0 || (!row.connectionId && Number(row.used) >= limit))) return;
  return { id: String(row.id), name: String(row.name) };
}

export async function listAIConnections(db: Knex, identity: WorkspaceIdentity): Promise<AIConnections> {
  return (await readAIConnectionsPage(db, identity, [])).data;
}

// The server-rendered workspace shell uses the same current authority as the list.
// Only the validated data projection is returned to the browser.
export function readAIConnectionsPage(
  db: Knex,
  identity: WorkspaceIdentity,
  permissions: readonly PermissionId[],
) {
  const { workspaceId, userId } = identity;
  return withCurrentWorkspaceRead(db, identity, permissions, async (trx, context) => {
    const manage = canManage(context.membership.role);
    // Keep the aggregate workspace-wide while restricting member details in SQL.
    const query = trx('workspaceMemberships as m')
      .join('users as u', 'u.id', 'm.userId')
      .join('workspaces as w', 'w.id', 'm.workspaceId')
      .leftJoin('workspaceSubscriptions as s', 's.workspaceId', 'm.workspaceId')
      .leftJoin('aiConnections as c', function () {
        this.on('c.workspaceId', 'm.workspaceId').andOn('c.userId', 'm.userId').andOnVal('c.pending', false);
      })
      .where('m.workspaceId', workspaceId);
    if (!manage) query.where('m.userId', userId);
    const rows = await query
      .select(
        'm.userId',
        'u.name',
        'm.role',
        'm.aiConnectionsEnabled as enabled',
        'c.id',
        'c.application',
        'w.planOverride',
        'w.planOverrideEndsAt',
        's.plan',
        's.status',
        's.paidThrough',
        's.recoveryUntil',
        trx.raw('statement_timestamp() AS now'),
        trx('aiConnections').where({ workspaceId, pending: false }).count('*').as('used'),
      )
      .orderBy(['u.name', 'm.userId', 'c.application']);
    const head = rows[0];
    if (!head) throw new AuthorizationAccessError();
    const { plan } = effectiveWorkspacePlan(head, head, head.now);
    const limit = getWorkspacePlan(plan).limits.aiConnections;
    const used = Number(head.used);
    const members = new Map<string, Member>();
    for (const { userId, name, role, enabled, id, application } of rows) {
      const member: Member = members.get(userId) ?? { userId, name, role, enabled, connections: [] };
      if (id) member.connections.push({ id, application });
      members.set(userId, member);
    }
    const data = aiConnectionsSchema.parse({
      workspaceId,
      viewerId: userId,
      canManage: manage,
      plan,
      used,
      limit,
      remaining: limit === null ? null : Math.max(0, limit - used),
      members: [...members.values()],
    });
    return { data, context };
  });
}

// Grant creation belongs exclusively to the verified OAuth flow. These web-session
// commands share its workspace lock, including when a member disables themselves.
export function changeAIConnection(db: Knex, identity: WorkspaceIdentity, change: AIConnectionChange) {
  const { workspaceId, userId } = identity;
  return withCurrentWorkspaceMutation(db, identity, [], async (trx, context) => {
    if (workspaceId !== change.workspaceId) throw new AuthorizationAccessError();
    const manage = canManage(context.membership.role);
    if (change.action === 'disconnect') {
      // A stale tab cannot remove a replacement grant for the same app.
      const target = trx('aiConnections').where({ workspaceId, id: change.connectionId });
      if (!manage) target.where({ userId });
      if (!(await target.delete())) throw new AuthorizationAccessError();
      return;
    }
    if (!manage || change.action !== 'eligibility') throw new AuthorizationAccessError();
    const target = { workspaceId, userId: change.memberId };
    const updated = await trx('workspaceMemberships')
      .where(target)
      .update({ aiConnectionsEnabled: change.enabled });
    if (!updated) throw new AuthorizationAccessError();
    if (!change.enabled) await trx('aiConnections').where(target).delete();
  });
}
