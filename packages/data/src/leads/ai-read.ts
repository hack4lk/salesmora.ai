import type { Knex } from 'knex';
import {
  leadListQuerySchema,
  leadNoteActivitySchema,
  leadStages,
  type AILeadRead,
  type AIReadAuthority,
} from '@salesmora/contracts';
import { AuthorizationAccessError, WorkspaceSuspendedError } from '../authorization/store';
import { visibleLeads, filteredLeadQuery } from './query';
import { applyLeadReference, assignmentMembers, ordered, select, type Row } from './read';

function summary(row: Row) {
  return {
    id: row.id,
    leadNumber: `LD-${String(row.leadNumber).padStart(4, '0')}`,
    version: row.version,
    name: row.name,
    service: row.serviceName ?? row.service,
    stage: row.stage,
    source: row.source,
    owner: row.ownerId ? { id: row.ownerId, name: row.ownerName, former: !row.memberId } : null,
    archived: !!row.archivedAt,
    needsAttention: row.needsAttention,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

function result<T>(rows: T[], total: number, { page, pageSize }: { page: number; pageSize: number }) {
  return { rows, total, page, pageSize, hasMore: page * pageSize < total };
}

// Server-only capability boundary. Never install a bearer snapshot as a general
// web authorization context or expose a transaction to a tool callback.
export async function readAILeads(db: Knex, authority: AIReadAuthority, tool: AILeadRead) {
  const { sub: userId, workspace: workspaceId, grants } = authority;
  const scope = grants['leads.read'];
  if (scope !== 'workspace' && scope !== 'assigned') throw new AuthorizationAccessError();
  if (tool.name === 'get_lead_assignees' && (scope !== 'workspace' || grants['leads.assign'] !== 'workspace'))
    throw new AuthorizationAccessError();
  const identity = { workspaceId, userId };
  return db.transaction(async (trx) => {
    // Keep current account and workspace safeguards in the same lock query.
    const workspace = await trx('workspaces as w')
      .join('users as u', function () {
        this.onVal('u.id', userId);
      })
      .where('w.id', workspaceId)
      .whereNull('w.deletionRequestedAt')
      .whereNull('u.deletionRequestedAt')
      .whereNull('u.suspendedAt')
      .forShare('w', 'u')
      .first('w.timezone', 'w.suspendedAt');
    if (!workspace) throw new AuthorizationAccessError();
    if (workspace.suspendedAt) throw new WorkspaceSuspendedError();

    if (tool.name === 'get_lead_assignees') {
      const { page, pageSize } = tool.args;
      const base = assignmentMembers(trx, workspaceId).whereNull('u.suspendedAt');
      const count = await base.clone().clearOrder().count('* as count').first();
      const rows = await base
        .select('u.id', 'u.name')
        .offset((page - 1) * pageSize)
        .limit(pageSize);
      return result(rows, Number(count?.count ?? 0), tool.args);
    }
    const query = visibleLeads(trx, identity, scope);
    if (tool.name === 'get_lead' || tool.name === 'get_lead_notes') {
      applyLeadReference(query, tool.args.leadId);
      if (tool.name === 'get_lead') {
        const row: Row | undefined = await select(query, trx).first();
        if (!row) throw new AuthorizationAccessError();
        return {
          ...summary(row),
          email: row.email,
          phone: row.phone,
          address: row.address,
          postalCode: row.postalCode,
          countryCode: row.countryCode,
          details: row.details,
          notes: row.notes,
          lastActivityAt: row.lastActivityAt,
        };
      }
      const { page, pageSize } = tool.args;
      // Hold the visible lead while paging notes so assignment cannot change mid-read.
      const lead = await query.forShare().first('l.id');
      if (!lead) throw new AuthorizationAccessError();
      const notes = trx('leadActivity').where({ workspaceId, leadId: lead.id, type: 'note' });
      const count = await notes.clone().count('* as count').first();
      const rows = await notes
        .select('id', 'actorName', 'changes', 'createdAt')
        .orderBy('createdAt', 'desc')
        .orderBy('id', 'desc')
        .limit(pageSize)
        .offset((page - 1) * pageSize);
      return result(
        rows.map((row) => ({
          id: row.id,
          authorName: row.actorName,
          createdAt: row.createdAt,
          ...leadNoteActivitySchema.parse(row.changes),
        })),
        Number(count?.count ?? 0),
        tool.args,
      );
    }
    if (tool.name !== 'search_leads' && tool.name !== 'get_lead_pipeline')
      throw new AuthorizationAccessError();
    const input = leadListQuerySchema.parse({ ...tool.args, workspaceId, view: 'list' });
    if (input.archived && grants['leads.archive'] !== 'workspace') throw new AuthorizationAccessError();
    if (scope === 'assigned' && input.ownerIds.some((id) => id !== 'me' && id !== userId))
      throw new AuthorizationAccessError();
    const base = filteredLeadQuery(query, input, identity, workspace.timezone);
    if (tool.name === 'get_lead_pipeline') {
      const groups: { stage: string; count: string }[] = await base
        .select('l.stage')
        .count('* as count')
        .groupBy('l.stage');
      return {
        counts: leadStages.map((stage) => ({
          stage,
          count: Number(groups.find((g) => g.stage === stage)?.count ?? 0),
        })),
      };
    }
    const count = await base.clone().count('* as count').first();
    const rows: Row[] = await ordered(select(base, trx), input)
      .offset((input.page - 1) * input.pageSize)
      .limit(input.pageSize);
    return result(rows.map(summary), Number(count?.count ?? 0), input);
  });
}
