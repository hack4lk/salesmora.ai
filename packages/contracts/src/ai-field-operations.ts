import { z } from 'zod';
import { calendarScheduleSchema } from './calendar';
import { createJobSchema, jobMutationSchema } from './job';
import { workOrderMutationSchema } from './work-order';

const jobScope = z.enum(['workspace', 'assigned']);
const orderScope = z.enum(['workspace', 'assigned_job']);
export const aiFieldOperationGrantsSchema = z.strictObject({
  'jobs.create': jobScope.optional(),
  'jobs.assign': jobScope.optional(),
  'jobs.schedule.update': jobScope.optional(),
  'jobs.status.update': jobScope.optional(),
  'jobs.complete': jobScope.optional(),
  'calendar.field.detail': z.enum(['workspace', 'own_assigned']).optional(),
  'calendar.field.schedule': z.enum(['workspace', 'own_assigned']).optional(),
  'workorders.assign': orderScope.optional(),
  'workorders.schedule.update': orderScope.optional(),
  'workorders.issue': orderScope.optional(),
  'workorders.progress': orderScope.optional(),
  'workorders.complete': orderScope.optional(),
});

const [, deadline, assignment, , , jobStatus] = jobMutationSchema.options;
const [, , crew, , task, , , completion] = workOrderMutationSchema.options;
const create = createJobSchema.shape;
export const aiFieldOperationSchema = z.discriminatedUnion('action', [
  z.strictObject({
    action: z.literal('create_job'), customerNumber: z.string().trim().regex(/^CU-\d{1,10}$/i),
    title: create.title, service: create.service, location: create.location, postalCode: create.postalCode,
    description: create.description, primaryOwnerId: create.primaryOwnerId, teamUserIds: create.teamUserIds,
  }),
  assignment.pick({ jobId: true, primaryOwnerId: true, teamUserIds: true }).extend({ action: z.literal('assign_job') }),
  deadline.pick({ jobId: true, completionDeadline: true }).extend({ action: z.literal('set_job_deadline') }),
  jobStatus.pick({ jobId: true, waitingReason: true }).extend({
    action: z.literal('change_job_status'), to: z.enum(['in-progress', 'waiting', 'needs-scheduling', 'scheduled', 'completed']),
  }),
  z.strictObject({
    action: z.literal('schedule_visit'), visitId: z.uuid(), scheduledDate: calendarScheduleSchema.shape.scheduledDate,
    arrivalWindow: calendarScheduleSchema.shape.arrivalWindow.optional(),
  }),
  crew.pick({ workOrderId: true, assigneeId: true, crewIds: true }).extend({ action: z.literal('assign_work_order') }),
  z.strictObject({ action: z.literal('advance_work_order'), workOrderId: z.uuid(), to: z.enum(['issued', 'in-progress']) }),
  task.pick({ workOrderId: true, taskId: true, done: true }).extend({ action: z.literal('check_work_order_task') }),
  z.strictObject({ action: z.literal('complete_work_order'), workOrderId: completion.shape.workOrderId, summary: completion.shape.summary }),
]);
export type AIFieldOperation = z.infer<typeof aiFieldOperationSchema>;
export const aiFieldPrepareSchema = z.strictObject({ operation: aiFieldOperationSchema });

export const aiFieldConfirmationSchema = z.strictObject({ reviewId: z.uuid(), confirmation: z.literal('confirm') });
export const aiFieldVisitSchema = z.strictObject({ visitId: z.uuid() });
export const aiFieldQueueSchema = z.strictObject({ date: calendarScheduleSchema.shape.scheduledDate.unwrap() });
export const aiFieldStaffSchema = z.strictObject({ search: z.string().trim().min(2).max(100) });
export const aiFieldTasksSchema = z.strictObject({ workOrderId: z.uuid() });

export function aiFieldToolSchema(schema: z.ZodType) {
  const json = z.toJSONSchema(schema, { io: 'input' });
  delete json.$schema;
  return { ...json, type: 'object' as const, additionalProperties: false };
}
