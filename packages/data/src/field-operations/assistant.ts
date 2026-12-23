import { createHash, randomUUID } from 'node:crypto';
import type { Knex } from 'knex';
import {
  aiFieldConfirmationSchema, aiFieldOperationSchema, aiFieldPrepareSchema, aiFieldQueueSchema, aiFieldStaffSchema, aiFieldTasksSchema, aiFieldVisitSchema,
  calendarScheduleCommandSchema, createJobSchema, jobMutationSchema, workOrderMutationSchema,
  type AIReadAuthority, type AIFieldOperation, type AuthorizationContext, type CalendarVisit, type PermissionId,
} from '@salesmora/contracts';
import { authorize, CalendarRevisionError, isClosedJob, isClosedWorkOrder, validateJobTransition } from '@salesmora/domain';
import { AuthorizationAccessError, withCurrentWorkspaceMutation, withCurrentWorkspaceRead } from '../authorization/store';
import { readCalendar, readCalendarVisitInTransaction } from '../calendar/read';
import { scheduleCalendarVisitInTransaction } from '../calendar/commands';
import { jobDeadlineContextInTransaction } from '../jobs/deadline';
import { createJobInTransaction, mutateJobInTransaction } from '../jobs/store';
import { formatJobNumber, scopedJobQuery } from '../jobs/query';
import { mutateWorkOrderInTransaction } from '../work-orders/mutations';
import { formatWorkOrderNumber, resource, scoped, selects, type Row } from '../work-orders/store';
import { resolveWorkspaceService } from '../services/store';
import { firstJobMayEnroll, mayActivateCustomerWorkflow, mayNotifySlackOfReschedule } from './effects';

type Context = AuthorizationContext;
type Actor = AIReadAuthority;
type Tx = Knex.Transaction;
type Result = { id: string; version: number; path: string };
type Candidate = {
  path: string; review: object; restricted?: string; commit: () => Promise<Result>;
};
type Stored = { operation: AIFieldOperation; reviewHash: string; expiresAt: Date; result: Result | null };
const source = 'assistant-confirmed';
const identity = (actor: Actor) => ({ workspaceId: actor.workspace, userId: actor.sub });

function hashReview(review: object) {
  return createHash('sha256').update(JSON.stringify(review)).digest('hex');
}

async function staff(trx: Tx, context: Context, ids: readonly string[], requireActive = false) {
  const idsToRead = [...new Set(ids)].sort();
  if (!idsToRead.length) return [];
  const query = trx('workspaceMemberships as m').join('users as u', 'u.id', 'm.userId')
    .where('m.workspaceId', context.workspaceId).whereIn('m.userId', idsToRead);
  if (requireActive) query.whereNull('u.deletionRequestedAt').whereNull('u.suspendedAt');
  const result = await query.select<{ id: string; name: string }[]>('u.id', 'u.name').orderBy('u.id');
  if (requireActive && result.length !== idsToRead.length) throw new AuthorizationAccessError();
  return result;
}

function people(primary: string | null, team: string[]) {
  return primary ? [primary, ...team] : team;
}

async function jobTarget(trx: Tx, context: Context, actor: Actor, id: string, assignedOnly = false) {
  const signed = actor.grants['jobs.read'];
  if (!signed) throw new AuthorizationAccessError();
  const job = await scopedJobQuery(trx, context, assignedOnly || signed === 'assigned').query.where('j.id', id)
    .first('j.id', 'j.jobNumber', 'j.title', 'j.primaryOwnerId', 'j.status', 'j.version',
      trx.raw(`to_char(j."scheduledDate", 'YYYY-MM-DD') AS "scheduledDate", to_char(j."completionDeadline", 'YYYY-MM-DD') AS "completionDeadline"`));
  if (!job) throw new AuthorizationAccessError();
  const team = await trx('jobTeamMembers').where({ workspaceId: context.workspaceId, jobId: id }).orderBy('userId').pluck<string[]>('userId');
  const target = { kind: 'job' as const, id, workspaceId: context.workspaceId, ownerId: job.primaryOwnerId, teamUserIds: team };
  return { job, team, target };
}

async function orderTarget(trx: Tx, context: Context, actor: Actor, id: string, assignedOnly = false) {
  const signed = actor.grants['workorders.read'];
  if (!signed) throw new AuthorizationAccessError();
  const narrow = assignedOnly || signed === 'assigned_job';
  const row = await scoped(trx, context, narrow).where('w.id', id).first<Row>(...selects(trx));
  if (!row || !authorize(context, { permission: 'workorders.read', resource: resource(row) }, { workOrdersAssignedOnly: narrow }).allowed)
    throw new AuthorizationAccessError();
  return row;
}

async function createCandidate(
  trx: Tx, context: Context, actor: Actor, reviewId: string, input: Extract<AIFieldOperation, { action: 'create_job' }>,
): Promise<Candidate> {
  const workspaceId = context.workspaceId;
  if (actor.grants['jobs.create'] !== 'workspace' || actor.grants['jobs.read'] !== 'workspace' ||
      actor.grants['customers.read'] !== 'workspace' || !authorize(context, { permission: 'jobs.create' }).allowed)
    throw new AuthorizationAccessError();
  const target = { kind: 'job' as const, id: reviewId, workspaceId, ownerId: input.primaryOwnerId, teamUserIds: input.teamUserIds };
  for (const permission of ['jobs.read', 'jobs.assign'] as const)
    if (!authorize(context, { permission, resource: target }).allowed) throw new AuthorizationAccessError();
  const customer = await trx('customers').where({ workspaceId, customerNumber: Number(input.customerNumber.slice(3)) })
    .whereNull('archivedAt').first('id', 'name', 'version');
  if (!customer || !authorize(context, { permission: 'customers.read', resource: {
    kind: 'customer', id: customer.id, workspaceId, related: [],
  } }).allowed) throw new AuthorizationAccessError();
  const deadline = await jobDeadlineContextInTransaction(trx, workspaceId);
  const service = await resolveWorkspaceService(trx, workspaceId, input.service);
  const command = createJobSchema.parse({
    workspaceId, submissionId: reviewId, customerId: customer.id, title: input.title, service,
    location: input.location, postalCode: input.postalCode, description: input.description,
    primaryOwnerId: input.primaryOwnerId, teamUserIds: input.teamUserIds,
    completionDeadline: deadline.projectedDate,
    deadlineIntent: { mode: 'workspace', revision: deadline.revision },
    deadlinePreview: { revision: deadline.revision, createdDate: deadline.createdDate, resolvedDate: deadline.projectedDate, timezone: deadline.timezone },
  });
  const assignedStaff = await staff(trx, context, people(input.primaryOwnerId, input.teamUserIds), true);
  return {
    path: '/jobs',
    review: { customer, title: command.title, service, location: command.location, postalCode: command.postalCode,
      description: command.description, primaryOwnerId: input.primaryOwnerId, staff: assignedStaff,
      status: 'needs-scheduling', deadline: command.deadlinePreview,
      notificationEffect: 'SalesMora can notify the primary owner and assigned team.' },
    restricted: await firstJobMayEnroll(trx, workspaceId, customer.id) ? 'This first Job could enroll the customer in marketing.'
      : await mayActivateCustomerWorkflow(trx, workspaceId, 'schedule') ? 'Creating the Job could affect a customer visit workflow.' : undefined,
    commit: async () => {
      const result = await createJobInTransaction(trx, context, command, { source, requireRead: true });
      return { id: result.jobId, version: result.version, path: `/jobs/${result.jobId}` };
    },
  };
}

type JobUpdate = Extract<AIFieldOperation, { jobId: string }>;
async function jobCandidate(trx: Tx, context: Context, actor: Actor, reviewId: string, input: JobUpdate): Promise<Candidate> {
  const permission = input.action === 'assign_job' ? 'jobs.assign' : input.action === 'set_job_deadline' ? 'jobs.schedule.update'
    : input.to === 'completed' ? 'jobs.complete' : 'jobs.status.update';
  const granted = actor.grants[permission];
  if (!granted) throw new AuthorizationAccessError();
  const { job, team, target } = await jobTarget(trx, context, actor, input.jobId, granted === 'assigned');
  if (!authorize(context, { permission, resource: target }).allowed) throw new AuthorizationAccessError();
  const path = `/jobs/${job.id}`;
  const base = { workspaceId: context.workspaceId, submissionId: reviewId, jobId: job.id, expectedVersion: job.version };
  const changes = input.action === 'assign_job'
    ? { action: 'assign', primaryOwnerId: input.primaryOwnerId, teamUserIds: input.teamUserIds }
    : input.action === 'set_job_deadline' ? { action: 'deadline', completionDeadline: input.completionDeadline }
      : { action: 'status', to: input.to, waitingReason: input.waitingReason, confirmed: true };
  const command = jobMutationSchema.parse({ ...base, ...changes });
  const beforeStaff = await staff(trx, context, people(job.primaryOwnerId, team));
  const afterStaff = input.action === 'assign_job'
    ? await staff(trx, context, people(input.primaryOwnerId, input.teamUserIds), true) : beforeStaff;
  const restricted = isClosedJob(job.status) ? 'Review changes to a closed Job in SalesMora.'
    : command.action === 'status' && await mayActivateCustomerWorkflow(
      trx, context.workspaceId, command.to === 'completed' ? 'complete' : 'schedule',
    ) ? 'The status change could trigger a customer workflow.' : undefined;
  return {
    path, restricted,
    review: { id: job.id, number: formatJobNumber(job.jobNumber), version: job.version, title: job.title,
      current: { ownerId: job.primaryOwnerId, staff: beforeStaff, status: job.status, completionDeadline: job.completionDeadline,
        scheduledDate: job.scheduledDate }, proposed: { ...changes, staff: afterStaff },
      notificationEffect: 'SalesMora can notify affected staff according to workspace rules.' },
    commit: async () => {
      if (command.action === 'status') validateJobTransition(job, command);
      const result = await mutateJobInTransaction(trx, context, command, source);
      return { id: result.jobId, version: result.version, path };
    },
  };
}

type OrderUpdate = Extract<AIFieldOperation, { workOrderId: string }>;
async function orderCandidate(trx: Tx, context: Context, actor: Actor, reviewId: string, input: OrderUpdate): Promise<Candidate> {
  const grant = input.action === 'assign_work_order' ? 'workorders.assign'
    : input.action === 'complete_work_order' ? 'workorders.complete'
      : input.action === 'advance_work_order' && input.to === 'issued' ? 'workorders.issue' : 'workorders.progress';
  const signed = actor.grants[grant];
  if (!signed) throw new AuthorizationAccessError();
  const row = await orderTarget(trx, context, actor, input.workOrderId, signed === 'assigned_job');
  const permission = grant === 'workorders.assign' ? 'workorders.update' : grant;
  if (!authorize(context, { permission, resource: resource(row) }).allowed) throw new AuthorizationAccessError();
  const workspaceId = context.workspaceId;
  const path = `/work-orders/${row.id}`;
  const beforeStaff = await staff(trx, context, people(row.primaryAssigneeId, row.crewIds));
  let afterStaff = beforeStaff;
  let restricted = row.archivedAt || isClosedWorkOrder(row.status) ? 'Review changes to a closed Work Order in SalesMora.' : undefined;
  let changes;
  let currentTask;
  switch (input.action) {
    case 'assign_work_order':
      afterStaff = await staff(trx, context, people(input.assigneeId, input.crewIds), true);
      changes = { action: 'assign', assigneeId: input.assigneeId, crewIds: input.crewIds };
      break;
    case 'advance_work_order':
      if (await mayActivateCustomerWorkflow(trx, workspaceId, 'complete'))
        restricted = 'The status change could affect a customer workflow.';
      changes = { action: 'status', to: input.to, confirmed: true };
      break;
    case 'check_work_order_task': {
      const task = await trx('workOrderTasks').where({ workspaceId, workOrderId: row.id, id: input.taskId }).first('done', 'label');
      if (!task) throw new AuthorizationAccessError();
      currentTask = task;
      changes = { action: 'task-toggle', taskId: input.taskId, done: input.done };
      break;
    }
    case 'complete_work_order': {
      const settings = await trx('workspaces').where({ id: workspaceId }).first('workOrderSignoffRequired');
      if (settings?.workOrderSignoffRequired) restricted = 'This Work Order requires a customer signature.';
      else if (await trx('workOrderTasks').where({ workspaceId, workOrderId: row.id, required: true, done: false }).first('id'))
        restricted = 'Required tasks are open. Review completion in SalesMora if an override is needed.';
      else if (await mayActivateCustomerWorkflow(trx, workspaceId, 'complete'))
        restricted = 'Completion could trigger a customer workflow.';
      changes = { action: 'complete', summary: input.summary };
      break;
    }
  }
  const command = workOrderMutationSchema.parse({ workspaceId, submissionId: reviewId, workOrderId: row.id, expectedVersion: row.version, ...changes });
  const possibleStaff = input.action === 'complete_work_order'
    ? await trx('workspaceMemberships').where({ workspaceId }).whereIn('role', ['owner', 'admin', 'office']).pluck<string[]>('userId') : [];
  if (input.action === 'complete_work_order' && row.jobOwnerId) possibleStaff.push(row.jobOwnerId);
  return {
    path, restricted,
    review: { id: row.id, number: formatWorkOrderNumber(row.workOrderNumber), title: row.title, version: row.version, status: row.status,
      current: { primaryAssigneeId: row.primaryAssigneeId, staff: beforeStaff, task: currentTask },
      proposed: { ...changes, staff: afterStaff },
      completionRecipients: await staff(trx, context, possibleStaff.filter(id => id !== context.userId)),
      notificationEffect: 'SalesMora can notify the affected staff for assignment, issue or completion.' },
    commit: async () => {
      const result = await mutateWorkOrderInTransaction(trx, context, command, { source });
      return { id: result.workOrderId, version: result.version, path };
    },
  };
}

async function visibleVisitRecords(trx: Tx, context: Context, actor: Actor, visit: CalendarVisit) {
  const ownOnly = actor.grants['calendar.read'] === 'own_assigned' || actor.grants['calendar.field.detail'] === 'own_assigned' ||
    actor.grants['calendar.field.schedule'] === 'own_assigned';
  const visible: CalendarVisit['records'] = [];
  for (const record of visit.records) {
    try {
      if (record.type === 'job') await jobTarget(trx, context, actor, record.id, ownOnly);
      else {
        const row = await orderTarget(trx, context, actor, record.id);
        if (ownOnly && (row.status === 'draft' || !people(row.primaryAssigneeId, row.crewIds).includes(context.userId))) continue;
      }
      visible.push(record);
    } catch (error) {
      if (!(error instanceof AuthorizationAccessError)) throw error;
    }
  }
  return visible;
}

function requireCalendarGrant(actor: Actor) {
  if (!actor.grants['calendar.read'] || !actor.grants['calendar.field.detail']) throw new AuthorizationAccessError();
}

function calendarPath(visit: CalendarVisit, date = visit.scheduledDate) {
  const query = new URLSearchParams({ visit: visit.id });
  if (date) query.set('date', date);
  return `/calendar?${query}`;
}

async function calendarCandidate(
  trx: Tx, context: Context, actor: Actor, reviewId: string, input: Extract<AIFieldOperation, { action: 'schedule_visit' }>,
): Promise<Candidate> {
  requireCalendarGrant(actor);
  if (!actor.grants['calendar.field.schedule']) throw new AuthorizationAccessError();
  const visit = await readCalendarVisitInTransaction(trx, context, input.visitId);
  const records = await visibleVisitRecords(trx, context, actor, visit);
  if (!records.length) throw new AuthorizationAccessError();
  const workspaceId = context.workspaceId;
  const total = await trx('calendarVisitRecords').where({ workspaceId, visitId: visit.id }).whereNull('endedAt').count('* as n').first();
  const path = calendarPath(visit);
  if (Number(total?.n) !== 1) return {
    path, restricted: 'Review the full shared visit in SalesMora.', review: { visitId: visit.id },
    commit: async () => { throw new CalendarRevisionError(); },
  };
  if (!visit.canReschedule || !visit.review || visit.review.records.length !== 1) throw new AuthorizationAccessError();
  const record = records[0];
  const scheduleGrant = record.type === 'job' ? actor.grants['jobs.schedule.update'] : actor.grants['workorders.schedule.update'];
  const restricted = input.scheduledDate === null ? 'Clear a scheduled date in SalesMora.'
      : !scheduleGrant ? 'The linked record schedule grant is unavailable.'
        : await mayActivateCustomerWorkflow(trx, workspaceId, 'schedule') ? 'The schedule change could trigger a customer workflow.'
          : visit.scheduledDate && await mayNotifySlackOfReschedule(trx, workspaceId) ? 'Rescheduling could post to Slack.' : undefined;
  if (record.type === 'job' && scheduleGrant === 'assigned') await jobTarget(trx, context, actor, record.id, true);
  if (record.type === 'work_order' && scheduleGrant === 'assigned_job') await orderTarget(trx, context, actor, record.id, true);
  const command = calendarScheduleCommandSchema.parse({
    workspaceId, visitId: visit.id, submissionId: reviewId, ...visit.review,
    schedule: { scheduledDate: input.scheduledDate, arrivalWindow: input.scheduledDate
      ? input.arrivalWindow === undefined ? visit.arrivalWindow : input.arrivalWindow : null },
  });
  return {
    path, restricted,
    review: { visitId: visit.id, version: command.expectedVisitVersion, records, timezone: visit.timezone,
      current: { scheduledDate: visit.scheduledDate, arrivalWindow: visit.arrivalWindow, plannedWork: visit.workTime ?? null },
      proposed: command.schedule, recordVersions: command.records, staff: visit.crew,
      notificationEffect: 'SalesMora can notify assigned staff of the visit change.' },
    commit: async () => {
      const result = await scheduleCalendarVisitInTransaction(trx, context, command, source);
      return { id: result.visitId, version: result.version, path: calendarPath(visit, input.scheduledDate) };
    },
  };
}

function candidate(trx: Tx, context: Context, actor: Actor, id: string, input: AIFieldOperation) {
  if (input.action === 'create_job') return createCandidate(trx, context, actor, id, input);
  if (input.action === 'schedule_visit') return calendarCandidate(trx, context, actor, id, input);
  if ('jobId' in input) return jobCandidate(trx, context, actor, id, input);
  return orderCandidate(trx, context, actor, id, input);
}

export function prepareAIFieldOperation(db: Knex, actor: Actor, enabled: readonly PermissionId[], raw: unknown) {
  const { operation } = aiFieldPrepareSchema.parse(raw);
  return withCurrentWorkspaceMutation(db, identity(actor), enabled, async (trx, context) => {
    const reviewId = randomUUID();
    const prepared = await candidate(trx, context, actor, reviewId, operation);
    if (prepared.restricted) return { state: 'handoff' as const, reason: prepared.restricted, path: prepared.path };
    const expiresAt = new Date(Date.now() + 10 * 60 * 1000);
    await trx('aiFieldReviews').insert({
      workspaceId: context.workspaceId, id: reviewId, actorId: context.userId, expiresAt,
      operation: JSON.stringify(operation), reviewHash: hashReview(prepared.review),
    });
    return { state: 'review' as const, reviewId, expiresAt: expiresAt.toISOString(), action: operation.action, ...prepared.review, path: prepared.path };
  });
}

export function confirmAIFieldOperation(db: Knex, actor: Actor, enabled: readonly PermissionId[], raw: unknown) {
  const { reviewId } = aiFieldConfirmationSchema.parse(raw);
  return withCurrentWorkspaceMutation(db, identity(actor), enabled, async (trx, context) => {
    const key = { workspaceId: context.workspaceId, id: reviewId, actorId: context.userId };
    const stored = await trx('aiFieldReviews').where(key).first<Stored>();
    if (!stored) throw new AuthorizationAccessError();
    const input = aiFieldOperationSchema.parse(stored.operation);
    const prepared = await candidate(trx, context, actor, reviewId, input);
    if (stored.result) {
      if (input.action === 'create_job') await jobTarget(trx, context, actor, stored.result.id);
      return { state: 'saved' as const, ...stored.result };
    }
    if (stored.expiresAt.getTime() <= Date.now()) throw new CalendarRevisionError();
    if (prepared.restricted) return { state: 'handoff' as const, reason: prepared.restricted, path: prepared.path };
    if (stored.reviewHash !== hashReview(prepared.review)) throw new CalendarRevisionError();
    const result = await prepared.commit();
    await trx('aiFieldReviews').where(key).update({ result: JSON.stringify(result) });
    return { state: 'saved' as const, ...result };
  });
}

export function readAIFieldVisit(db: Knex, actor: Actor, enabled: readonly PermissionId[], raw: unknown) {
  const { visitId } = aiFieldVisitSchema.parse(raw);
  requireCalendarGrant(actor);
  return withCurrentWorkspaceRead(db, identity(actor), enabled, async (trx, context) => {
    const visit = await readCalendarVisitInTransaction(trx, context, visitId);
    const records = await visibleVisitRecords(trx, context, actor, visit);
    if (!records.length) throw new AuthorizationAccessError();
    return { id: visit.id, date: visit.scheduledDate, arrivalWindow: visit.arrivalWindow,
      timezone: visit.timezone, records, path: calendarPath(visit) };
  });
}

export function listAIUnscheduledVisits(db: Knex, actor: Actor, enabled: readonly PermissionId[], raw: unknown) {
  const { date } = aiFieldQueueSchema.parse(raw);
  requireCalendarGrant(actor);
  const who = identity(actor);
  return withCurrentWorkspaceRead(db, who, enabled, async (trx, context) => {
    const calendar = await readCalendar(trx, who, enabled, { workspaceId: who.workspaceId, date });
    const rows = [];
    for (const visit of calendar.unscheduled) {
      const records = await visibleVisitRecords(trx, context, actor, visit);
      if (records.length) rows.push({ id: visit.id, records, path: calendarPath(visit, date) });
    }
    return { timezone: calendar.timezone, rows };
  });
}

export function searchAIFieldStaff(db: Knex, actor: Actor, enabled: readonly PermissionId[], raw: unknown) {
  const { search } = aiFieldStaffSchema.parse(raw);
  return withCurrentWorkspaceRead(db, identity(actor), enabled, async (trx, context) => {
    const base = { id: context.workspaceId, workspaceId: context.workspaceId };
    const job = actor.grants['jobs.read'] && actor.grants['jobs.assign'] &&
      authorize(context, { permission: 'jobs.assign', resource: { ...base, kind: 'job', ownerId: null, teamUserIds: [] } }).allowed;
    const order = actor.grants['workorders.read'] && actor.grants['workorders.assign'] &&
      authorize(context, { permission: 'workorders.update', resource: { ...base, kind: 'work_order', job: null } }).allowed;
    if (!job && !order) throw new AuthorizationAccessError();
    const rows = await trx('workspaceMemberships as m').join('users as u', 'u.id', 'm.userId')
      .where('m.workspaceId', context.workspaceId).whereNull('u.deletionRequestedAt').whereNull('u.suspendedAt')
      .whereRaw('position(? in lower(u.name)) > 0', [search.toLocaleLowerCase('en-US')])
      .select('u.id', 'u.name').orderBy('u.name').orderBy('u.id').limit(26);
    return { rows: rows.slice(0, 25), hasMore: rows.length > 25 };
  });
}

export function readAIFieldTasks(db: Knex, actor: Actor, enabled: readonly PermissionId[], raw: unknown) {
  const { workOrderId } = aiFieldTasksSchema.parse(raw);
  const signed = actor.grants['workorders.progress'] ?? actor.grants['workorders.complete'];
  if (!signed) throw new AuthorizationAccessError();
  return withCurrentWorkspaceRead(db, identity(actor), enabled, async (trx, context) => {
    const row = await orderTarget(trx, context, actor, workOrderId, signed === 'assigned_job');
    if (!(actor.grants['workorders.progress'] && authorize(context, { permission: 'workorders.progress', resource: resource(row) }).allowed) &&
        !(actor.grants['workorders.complete'] && authorize(context, { permission: 'workorders.complete', resource: resource(row) }).allowed))
      throw new AuthorizationAccessError();
    const tasks = await trx('workOrderTasks').where({ workspaceId: context.workspaceId, workOrderId })
      .select('id', 'label', 'required', 'done').orderBy('position').orderBy('id');
    return { number: formatWorkOrderNumber(row.workOrderNumber), version: row.version, tasks, path: `/work-orders/${row.id}` };
  });
}
