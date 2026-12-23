import { createHash } from 'node:crypto';
import type { Knex } from 'knex';
import { aiCalendarVisitRangeSchema, calendarQuerySchema, calendarAdvisorySchema, type CalendarQuery, type CalendarVisit, type CalendarResult,
  type CalendarQueryValue, type CalendarExportOutputScopes, type AuthorizationContext, type AIReadAuthority, type PermissionId, type AuthorizationResource, type JobStatus, type WorkOrderStatus, type arrivalWindows } from '@salesmora/contracts';
import { addCalendarDays, calendarWeekStart, calendarAvailabilityWarnings, authorize, resolveAuthorizedCollectionScope, CalendarRevisionError } from '@salesmora/domain';
import { AuthorizationAccessError, withCurrentWorkspaceRead, withWorkspaceAuthorization, type WorkspaceIdentity } from '../authorization/store';
import { formatJobNumber } from '../jobs/query';

type Row = {
  visitId: string; visitVersion: number; workspaceId: string; id: string; type: 'job' | 'work_order'; number: number; title: string; status: JobStatus | WorkOrderStatus; version: number;
  customerName: string; location: string; scheduledDate: string | null; arrivalWindow: typeof arrivalWindows[number] | null; deadline: string | null;
  workTime: CalendarVisit["workTime"]; workTimezone: string | null; workStartsAt: Date | null; workEndsAt: Date | null; bookingGapMinutes: number | null;
  primaryId: string | null; people: string[]; jobId: string; jobOwnerId: string | null; jobTeam: string[]; activeCount: number;
};
type TodayJobVisitRow = Pick<Row, 'visitId' | 'arrivalWindow'> & { jobNumber: number };
type PersonalJobVisitRow = TodayJobVisitRow & { date: string };
const peopleSQL = (primary: string, table: string, alias: string, foreign: string, row: string) =>
  `ARRAY(SELECT DISTINCT p FROM unnest(ARRAY[${primary}]::text[] || ARRAY(SELECT ${alias}."userId" FROM "${table}" ${alias} WHERE ${alias}."workspaceId"=${row}."workspaceId" AND ${alias}."${foreign}"=${row}.id)) p WHERE p IS NOT NULL)`;
const jobTeamSQL = `ARRAY(SELECT jt."userId" FROM "jobTeamMembers" jt WHERE jt."workspaceId"=j."workspaceId" AND jt."jobId"=j.id)`;
const jobPeople = peopleSQL('j."primaryOwnerId"', 'jobTeamMembers', 'jt', 'jobId', 'j');
const orderPeople = peopleSQL('w."primaryAssigneeId"', 'workOrderCrew', 'wc', 'workOrderId', 'w');
const scopes = (context: AuthorizationContext) => ({
  job: resolveAuthorizedCollectionScope(context, 'jobs.read'), work_order: resolveAuthorizedCollectionScope(context, 'workorders.read') });
function calendarScope(context: AuthorizationContext) {
  const scope = resolveAuthorizedCollectionScope(context, 'calendar.read');
  if (!scope.allowed || !['workspace', 'own_assigned'].includes(scope.scope)) throw new AuthorizationAccessError();
  return scope.scope === 'own_assigned' ? 'own' as const : 'workspace' as const;
}
function calendarJobVisits(trx: Knex.Transaction, context: AuthorizationContext, assignedOnly: boolean) {
  const jobs = trx('jobs as j').join('calendarVisitRecords as r', q => q.on('r.workspaceId', 'j.workspaceId').andOn('r.jobId', 'j.id'))
    .join('calendarVisits as v', q => q.on('v.workspaceId', 'r.workspaceId').andOn('v.id', 'r.visitId'))
    .where('j.workspaceId', context.workspaceId).whereNull('r.endedAt').whereNotIn('j.status', ['completed', 'canceled']);
  if (assignedOnly) jobs.whereRaw('? = ANY(' + jobPeople + ')', [context.userId]);
  return jobs;
}
export function scopedCalendarRecordsQuery(
  trx: Knex.Transaction, context: AuthorizationContext, range?: { from:string;to:string }, ownOnly = false,
  exportScopes?: CalendarExportOutputScopes,
) {
  const scope = scopes(context), own = ownOnly || calendarScope(context) === 'own';
  const jobs = calendarJobVisits(trx, context, own || (scope.job.allowed && scope.job.scope === 'assigned'));
  const orders = trx('workOrders as w').join('jobs as j', q => q.on('j.workspaceId', 'w.workspaceId').andOn('j.id', 'w.jobId'))
    .join('calendarVisitRecords as r', q => q.on('r.workspaceId', 'w.workspaceId').andOn('r.workOrderId', 'w.id'))
    .join('calendarVisits as v', q => q.on('v.workspaceId', 'r.workspaceId').andOn('v.id', 'r.visitId'))
    .where('w.workspaceId', context.workspaceId).whereNull('r.endedAt').whereNull('w.archivedAt').whereNotIn('w.status', ['completed', 'canceled']);
  // Every linked record shares its visit date. Restrict visits before computing people,
  // deadlines and full active membership, while retaining the entire unscheduled queue.
  if (range) for (const records of [jobs,orders]) records.where(q => q.whereBetween('v.scheduledDate',[range.from,range.to]).orWhereNull('v.scheduledDate'));
  const jobAllowed = scope.job.allowed && ['workspace', 'assigned'].includes(scope.job.scope);
  const orderAllowed = scope.work_order.allowed && ['workspace', 'assigned_job'].includes(scope.work_order.scope);
  if (!jobAllowed) jobs.whereRaw('false');
  if (!orderAllowed) orders.whereRaw('false');
  if (ownOnly) orders.whereNot('w.status', 'draft');
  if (scope.work_order.allowed && scope.work_order.scope === 'assigned_job') {
    orders.whereNot('w.status', 'draft').whereRaw('(? = ANY(' + orderPeople + ') OR ? = ANY(' + jobPeople + '))', [context.userId, context.userId]);
  }
  if (own) orders.whereRaw('? = ANY(' + orderPeople + ')', [context.userId]);
  if (exportScopes) {
    if (exportScopes.jobs.kind === 'unavailable') jobs.whereRaw('false');
    else if (exportScopes.jobs.scope === 'assigned') jobs.whereRaw('? = ANY(' + jobPeople + ')', [context.userId]);
    if (exportScopes.workOrders.kind === 'unavailable') orders.whereRaw('false');
    else if (exportScopes.workOrders.scope === 'assigned_job') {
      orders.whereNot('w.status', 'draft').whereRaw('(? = ANY(' + orderPeople + ') OR (?::boolean AND ? = ANY(' + jobPeople + ')))',
        [context.userId, jobAllowed, context.userId]);
    }
  }
  const common = `v.id AS "visitId", v.version AS "visitVersion", v."workspaceId", to_char(v."scheduledDate",'YYYY-MM-DD') AS "scheduledDate", v."arrivalWindow", v."workTime", v."workTimezone",v."workStartsAt",v."workEndsAt",v."bookingGapMinutes",
    (SELECT count(*)::int FROM "calendarVisitRecords" allr WHERE allr."workspaceId"=v."workspaceId" AND allr."visitId"=v.id AND allr."endedAt" IS NULL) AS "activeCount"`;
  jobs.select(trx.raw(`${common}, j.id, 'job' AS type, j."jobNumber" AS number, j.title, j.status, j.version, j."customerName", j.location,
    to_char(j."completionDeadline",'YYYY-MM-DD') AS deadline, j."primaryOwnerId" AS "primaryId", ${jobPeople} AS people, j.id AS "jobId", j."primaryOwnerId" AS "jobOwnerId", ${jobTeamSQL} AS "jobTeam"`));
  // Only a Job already readable in this Calendar scope may contribute a completion deadline.
  const limitedParent = jobAllowed && (own || (scope.job.allowed && scope.job.scope === 'assigned'));
  const parentVisible = jobAllowed ? `j.status NOT IN ('completed','canceled') AND (${limitedParent ? '? = ANY(' + jobPeople + ')' : 'true'})` : 'false';
  orders.select(trx.raw(`${common}, w.id, 'work_order' AS type, w."workOrderNumber" AS number, w.title, w.status, w.version, j."customerName", j.location,
    CASE WHEN ${parentVisible} THEN to_char(j."completionDeadline",'YYYY-MM-DD') ELSE NULL END AS deadline,
    w."primaryAssigneeId" AS "primaryId", ${orderPeople} AS people, j.id AS "jobId", j."primaryOwnerId" AS "jobOwnerId", ${jobTeamSQL} AS "jobTeam"`, limitedParent ? [context.userId] : []));
  return jobs.unionAll([orders]);
}
function resource(row: Row): AuthorizationResource {
  if (row.type === 'job') return { kind: 'job', id: row.id, workspaceId: row.workspaceId, ownerId: row.primaryId, teamUserIds: row.jobTeam };
  return { kind: 'work_order', id: row.id, workspaceId: row.workspaceId, primaryAssigneeId: row.primaryId, assigneeIds: row.people,
    job: { kind: 'job', id: row.jobId, workspaceId: row.workspaceId, ownerId: row.jobOwnerId, teamUserIds: row.jobTeam } };
}
function canSchedule(context: AuthorizationContext, row: Row) {
  return authorize(context, { permission: row.type === 'job' ? 'jobs.schedule.update' : 'workorders.schedule.update', resource: resource(row) }).allowed;
}
function candidates(trx: Knex.Transaction, query: CalendarQueryValue, viewerId: string) {
  const ids = trx('visible as f').select('f.visitId').groupBy('f.visitId');
  if (query.recordType !== 'all') ids.where('f.type', query.recordType);
  if (query.status !== 'all') { const [type, status] = query.status.split(':'); ids.where({ 'f.type': type, 'f.status': status }); }
  if (query.customerQuery.trim()) ids.whereRaw(`f."customerName" ILIKE ? ESCAPE '\\'`, ['%' + query.customerQuery.trim().replace(/[\\%_]/g, '\\$&') + '%']);
  const person = query.person === 'me' ? viewerId : query.person.startsWith('member:') ? query.person.slice(7) : null;
  if (person) ids.whereExists(trx('visible as p').select(trx.raw('1')).whereRaw('p."visitId"=f."visitId" AND ? = ANY(p.people)', [person]));
  if (query.person === 'unassigned') ids.whereNotExists(trx('visible as p').select(trx.raw('1')).whereRaw('p."visitId"=f."visitId" AND cardinality(p.people)>0'));
  return ids;
}
async function metadata(trx: Knex.Transaction, context: AuthorizationContext) {
  const scope = calendarScope(context);
  const workspace = await trx('workspaces').where({ id: context.workspaceId }).select('timezone').first();
  const { today } = (await trx.raw(`SELECT to_char(current_timestamp AT TIME ZONE ?, 'YYYY-MM-DD') AS today`, [workspace.timezone])).rows[0];
  return { scope, timezone: workspace.timezone as string, today: today as string };
}
function requireAIJobScheduleRead(context: AuthorizationContext) {
  const jobs = resolveAuthorizedCollectionScope(context, 'jobs.read');
  if (!jobs.allowed || (jobs.scope !== 'workspace' && jobs.scope !== 'assigned')) throw new AuthorizationAccessError();
}

function personalJobVisitWindow(trx: Knex.Transaction, context: AuthorizationContext, from: string, to: string, limit: number) {
  return calendarJobVisits(trx, context, true).whereBetween('v.scheduledDate', [from, to])
    .groupBy('v.id', 'v.scheduledDate', 'v.arrivalWindow')
    .select<PersonalJobVisitRow[]>('v.id as visitId', 'v.arrivalWindow',
      trx.raw(`to_char(v."scheduledDate", 'YYYY-MM-DD') as date`), trx.raw('min(j."jobNumber") as "jobNumber"'))
    .orderBy('v.scheduledDate').orderBy('v.arrivalWindow', 'asc', 'last').orderBy('v.id')
    .limit(limit + 1);
}

export async function readAITodayJobVisits(db: Knex, authority: AIReadAuthority, enabled: readonly PermissionId[]) {
  if (!authority.grants['calendar.read'] || !authority.grants['jobs.read']) throw new AuthorizationAccessError();
  const identity = { workspaceId: authority.workspace, userId: authority.sub };
  return withCurrentWorkspaceRead(db, identity, enabled, async (trx, context) => {
    requireAIJobScheduleRead(context);
    const { today, timezone } = await metadata(trx, context);
    const limit = 10;
    const rows = await personalJobVisitWindow(trx, context, today, today, limit);
    return {
      date: today,
      timezone,
      visits: rows.slice(0, limit).map(({ visitId, arrivalWindow, jobNumber }) => ({
        visitId, arrivalWindow, jobNumber: formatJobNumber(jobNumber),
      })),
      hasMore: rows.length > limit,
    };
  });
}
export async function readAIJobVisitRange(db: Knex, authority: AIReadAuthority, enabled: readonly PermissionId[], raw: unknown) {
  if (!authority.grants['calendar.read'] || !authority.grants['jobs.read'] || authority.grants['calendar.visits.detail'] !== 'enabled')
    throw new AuthorizationAccessError();
  const { from, to } = aiCalendarVisitRangeSchema.parse(raw);
  const identity = { workspaceId: authority.workspace, userId: authority.sub };
  return withCurrentWorkspaceRead(db, identity, enabled, async (trx, context) => {
    requireAIJobScheduleRead(context);
    const { timezone } = await metadata(trx, context);
    const limit = 25;
    const rows = await personalJobVisitWindow(trx, context, from, to, limit);
    return {
      from, to, timezone, hasMore: rows.length > limit,
      visits: rows.slice(0, limit).map(({ visitId, date, arrivalWindow, jobNumber }) => ({
        visitId, date, arrivalWindow, jobNumber: formatJobNumber(jobNumber),
      })),
    };
  });
}

async function project(trx: Knex.Transaction, context: AuthorizationContext, rows: Row[], meta: Awaited<ReturnType<typeof metadata>>): Promise<CalendarVisit[]> {
  const ids = [...new Set(rows.flatMap(row => row.people))];
  const names = await trx('users').whereIn('id', meta.scope === 'own' ? [context.userId] : ids).select('id', 'name');
  const name = new Map<string, string>(names.map(row => [row.id, row.name]));
  const grouped = new Map<string, Row[]>();
  for (const row of rows) grouped.set(row.visitId, [...(grouped.get(row.visitId) ?? []), row]);
  return [...grouped.values()].map(records => {
    records.sort((a, b) => a.type.localeCompare(b.type) || a.number - b.number || a.id.localeCompare(b.id));
    const row = records[0], allowed = records.length === row.activeCount && records.every(r => canSchedule(context, r));
    const people = [...new Set(records.flatMap(r => r.people))].filter(id => meta.scope !== 'own' || id === context.userId);
    const deadlines = records.map(r => r.deadline).filter((d): d is string => !!d).sort();
    const refs = records.map(r => ({ type: r.type, id: r.id, expectedVersion: r.version }));
    return { id: row.visitId, title: row.title, customerName: row.customerName, location: row.location || null, nextStep: null,
      scheduledDate: row.scheduledDate, arrivalWindow: row.arrivalWindow, timezone: meta.timezone,
      workTime: row.workTime ?? null, workTimezone: row.workTimezone, workStartsAt: row.workStartsAt?.toISOString() ?? null, workEndsAt: row.workEndsAt?.toISOString() ?? null,
      records: records.map(r => r.type === 'job' ? { type: 'job' as const, id: r.id, number: formatJobNumber(r.number), title: r.title, status: r.status as JobStatus }
        : { type: 'work_order' as const, id: r.id, number: `WO-${String(r.number).padStart(4, '0')}`, title: r.title, status: r.status as WorkOrderStatus }),
      crew: people.map(id => ({ id, name: name.get(id) ?? 'Former teammate' })),
      completionDeadline: deadlines.length ? { date: deadlines[0], overdue: deadlines[0] < meta.today } : null,
      waiting: records.some(r => r.type === 'job' && r.status === 'waiting'), canReschedule: allowed,
      revision: createHash('sha256').update(JSON.stringify([row.visitVersion, refs])).digest('hex'),
      review: allowed ? { expectedVisitVersion: row.visitVersion, records: refs } : null };
  });
}
/** One shared member visibility constraint for Calendar and availability. */
export async function calendarMembersQuery(trx: Knex.Transaction, context: AuthorizationContext, personId?: string): Promise<{ id: string; name: string }[]> {
  const memberScope = calendarScope(context);
  const scope = scopes(context), wide = memberScope === 'workspace' && [scope.job, scope.work_order].some(s => s.allowed && s.scope === 'workspace');
    const scopedPeople: { id: string }[] = !wide && memberScope === 'workspace'
      ? await trx.with('visible',scopedCalendarRecordsQuery(trx,context)).from('visible').select(trx.raw('DISTINCT unnest(people) AS id')) : [];
  return trx('workspaceMemberships as m').join('users as u', 'u.id', 'm.userId').where('m.workspaceId', context.workspaceId).whereNull('u.deletionRequestedAt').whereNull('u.suspendedAt')
      .modify(q => { if (!wide) q.whereIn('u.id', memberScope === 'own' ? [context.userId] : [...new Set([context.userId, ...scopedPeople.map(p => p.id)])]); })
      .modify(q => { if (personId) q.where('u.id', personId); }).select('u.id', 'u.name').orderBy('u.name').orderBy('u.id');
}
export async function readCalendar(db: Knex, identity: WorkspaceIdentity, enabled: readonly PermissionId[], raw: CalendarQuery): Promise<CalendarResult> {
  const input = calendarQuerySchema.parse(raw);
  if (input.workspaceId !== identity.workspaceId) throw new AuthorizationAccessError();
  return withWorkspaceAuthorization(db, identity, enabled, false, async (trx, context) => {
    return readCalendarInTransaction(trx, context, input);
  });
}
async function readCalendarInTransaction(trx: Knex.Transaction, context: AuthorizationContext, input: CalendarQueryValue): Promise<CalendarResult> {
    const meta = await metadata(trx, context), weekDate = calendarWeekStart(input.date ?? meta.today);
    const query = { ...input, date: weekDate, person: meta.scope === 'own' ? 'me' : input.person };
    const base = () => trx.with('visible', scopedCalendarRecordsQuery(trx, context,{ from:weekDate,to:addCalendarDays(weekDate,6) }));
    const matching = () => candidates(trx, query, context.userId);
    const queueCount = await base().from('visible').whereNull('scheduledDate').whereIn('visitId', matching()).countDistinct('visitId as count').first() as { count: string };
    const unscheduledTotal = Number(queueCount.count), queuePages = Math.max(1, Math.ceil(unscheduledTotal / 10));
    query.queuePage = Math.min(query.queuePage, queuePages);
    const queue = trx('visible').select('visitId').whereNull('scheduledDate').whereIn('visitId', matching()).groupBy('visitId')
      .orderByRaw("min(deadline) ASC NULLS LAST, min(CASE WHEN type='job' THEN '0:' ELSE '1:' END || lpad(number::text,12,'0')) ASC").orderBy('visitId').limit(10).offset((query.queuePage - 1) * 10);
    const rows: Row[] = await base().from('visible').select('*').where(q => q.whereBetween('scheduledDate', [weekDate, addCalendarDays(weekDate, 6)]).whereIn('visitId', matching()).orWhereIn('visitId', queue));
    const visits = await project(trx, context, rows, meta);
    const members = await calendarMembersQuery(trx, context);
    const entries = visits.filter((v): v is CalendarVisit & { scheduledDate: string } => v.scheduledDate !== null);
    const unscheduled = visits.filter(v => v.scheduledDate === null).sort((a, b) => (a.completionDeadline?.date ?? '9999').localeCompare(b.completionDeadline?.date ?? '9999') || a.records[0].number.localeCompare(b.records[0].number, 'en', { numeric: true }) || a.id.localeCompare(b.id));
    // Launcher availability only; each selected visit has its own complete-record capability check.
    const ownJob = { kind: 'job' as const, id: context.workspaceId, workspaceId: context.workspaceId, ownerId: context.userId, teamUserIds: [] };
    const canPlan = authorize(context, { permission: 'jobs.schedule.update', resource: ownJob }).allowed || authorize(context, { permission: 'workorders.schedule.update', resource: { kind: 'work_order', id: context.workspaceId, workspaceId: context.workspaceId, primaryAssigneeId: context.userId, assigneeIds: [context.userId], job: ownJob } }).allowed;
    return { query, weekDate, today: meta.today, timezone: meta.timezone, scope: meta.scope, viewerId: context.userId, members,
      canSchedule: canPlan, entries, unscheduled, unscheduledTotal, queuePages };
}
/** Bounded Home projection: count explicit authorized visit identities, then project only five. */
export async function readHomeScheduleInTransaction(trx: Knex.Transaction, context: AuthorizationContext, today: string) {
  const meta = await metadata(trx, context);
  const own = context.membership.role === 'field';
  const visible = () => trx.with('visible', scopedCalendarRecordsQuery(trx, context, { from: today, to: today }, own));
  const total = Number((await visible().from('visible').where('scheduledDate', today).countDistinct('visitId as count').first()).count);
  if (!Number.isSafeInteger(total) || total < 0) throw new Error('The Home visit total is invalid.');
  const ids = trx('visible').select('visitId').where('scheduledDate', today).groupBy('visitId')
    .orderByRaw('min("arrivalWindow") ASC NULLS LAST').orderBy('visitId').limit(5);
  const rows: Row[] = await visible().from('visible').select('*').whereIn('visitId', ids);
  const visits = await project(trx, context, rows, { ...meta, today, scope: own ? 'own' : meta.scope });
  visits.sort((a, b) => (a.arrivalWindow ?? '99').localeCompare(b.arrivalWindow ?? '99') || a.id.localeCompare(b.id));
  return { total, visits, scope: own ? 'own' as const : meta.scope };
}
export async function readCalendarVisit(db: Knex, identity: WorkspaceIdentity, enabled: readonly PermissionId[], visitId: string): Promise<CalendarVisit> {
  return withWorkspaceAuthorization(db, identity, enabled, false,
    (trx, context) => readCalendarVisitInTransaction(trx, context, visitId));
}
export async function readCalendarVisitInTransaction(trx: Knex.Transaction, context: AuthorizationContext, visitId: string): Promise<CalendarVisit> {
  // Reuse the strict identity validator without accepting unrelated query parameters.
  calendarAdvisorySchema.shape.visitId.parse(visitId);
  const meta = await metadata(trx, context);
  const rows: Row[] = await trx.with('visible', scopedCalendarRecordsQuery(trx, context)).from('visible').where({ visitId }).select('*');
  if (!rows.length) throw new AuthorizationAccessError();
  return (await project(trx, context, rows, meta))[0];
}
export async function readCalendarAdvisories(db: Knex, identity: WorkspaceIdentity, enabled: readonly PermissionId[], raw: unknown) {
  const input = calendarAdvisorySchema.parse(raw);
  if (input.workspaceId !== identity.workspaceId) throw new AuthorizationAccessError();
  return withWorkspaceAuthorization(db, identity, enabled, false, async (trx, context) => {
    const target = await readCalendarVisitInTransaction(trx, context, input.visitId);
    if (!target.canReschedule) throw new AuthorizationAccessError();
    if (target.revision !== input.revision) throw new CalendarRevisionError();
    if (!input.schedule.scheduledDate) return { messages: [] as string[] };
    const result = await readCalendarInTransaction(trx, context, calendarQuerySchema.parse({ workspaceId: identity.workspaceId, date: input.schedule.scheduledDate }));
    const others = result.entries.filter(v => v.id !== target.id && v.scheduledDate === input.schedule.scheduledDate);
    const messages: string[] = [];
    const workTime = input.schedule.workTime === undefined ? target.workTime : input.schedule.workTime;
    let planned: { start: Date; finish: Date } | undefined;
    if (workTime) {
      const zone = JSON.stringify(workTime) === JSON.stringify(target.workTime) ? target.workTimezone ?? target.timezone : target.timezone;
      const { rows: [interval] } = await trx.raw(`SELECT calendar_local_work_at(?::date + ?::time,?) AS start,
        calendar_local_work_at(?::date + ?::time + make_interval(mins => ?::int),?) AS finish`,
      [input.schedule.scheduledDate,workTime.startTime,zone,input.schedule.scheduledDate,workTime.startTime,workTime.durationMinutes,zone]);
      if (!interval.start || !interval.finish || interval.finish.getTime() - interval.start.getTime() !== workTime.durationMinutes * 60000)
        messages.push('Choose planned work times outside a daylight-saving clock change.');
      else planned = interval;
    }
    const span = (window: string) => window.split('-').map(t => Number(t.slice(0, 2)) * 60 + Number(t.slice(3)));
    // One indexed batch for the already-authorized people, independent of visible card limits.
    const availabilityRows = await trx('calendarPersonAvailability as a')
      .join('workspaceMemberships as m', q => q.on('m.workspaceId', 'a.workspaceId').andOn('m.userId', 'a.personId'))
      .join('users as u', 'u.id', 'a.personId').where('a.workspaceId', identity.workspaceId).whereIn('a.personId', target.crew.map(person => person.id))
      .whereNull('u.deletionRequestedAt').whereNull('u.suspendedAt').select('a.personId', 'a.availability', 'a.timezone');
    const availability = new Map(availabilityRows.map(row => [row.personId, row]));
    for (const person of target.crew) {
      const rules = availability.get(person.id);
      messages.push(...calendarAvailabilityWarnings({ personName: person.name, availability: rules?.availability ?? null,
        timezone: rules?.timezone ?? target.timezone, scheduleTimezone: target.timezone, scheduledDate: input.schedule.scheduledDate, planned }));
      const work = others.filter(v => v.crew.some(p => p.id === person.id));
      if (planned && work.some(v => v.workStartsAt && v.workEndsAt && planned!.start.getTime() < Date.parse(v.workEndsAt) && Date.parse(v.workStartsAt) < planned!.finish.getTime()))
        messages.push(`${person.name} has overlapping planned work in the schedule you can access.`);
      if (workTime && work.some(v => !v.workTime)) messages.push(`${person.name} has visits without recorded work time; availability is not fully checked.`);
      if (work.length + 1 >= 4) messages.push(`${person.name} would have ${work.length + 1} visits on this date in the schedule you can access.`);
      if (input.schedule.arrivalWindow && work.some(v => { if (!v.arrivalWindow) return false;
        const [a, b] = span(input.schedule.arrivalWindow!), [c, d] = span(v.arrivalWindow); return a < d && c < b; })) {
        messages.push(`${person.name} has an overlapping arrival window in the schedule you can access.`);
      }
    }
    return { messages };
  });
}
