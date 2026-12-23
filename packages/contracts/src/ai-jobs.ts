import { z } from 'zod';
import { jobMutationSchema, jobQuerySchema } from './job';

export const aiJobLookupSchema = z.strictObject({
  jobNumber: z.string().trim().regex(/^[Jj]-(?:\d{4}|[1-9]\d{4,9})$/)
    .refine(value => {
      const number = Number(value.slice(2));
      return number > 0 && number <= 2147483647;
    })
    .describe('Exact SalesMora job number, such as J-0042'),
});
export type AIJobLookup = z.infer<typeof aiJobLookupSchema>;

const scope = z.enum(['workspace', 'assigned']);
export const aiJobManagementGrantsSchema = z.strictObject({
  'jobs.detail': scope.optional(),
  'jobs.update': scope.optional(),
});
export type AIJobManagementGrants = z.infer<typeof aiJobManagementGrantsSchema>;

const edit = jobMutationSchema.options[4].shape;
export const aiJobInputs = {
  search_jobs: jobQuerySchema.pick({ page: true, pageSize: true }).extend({
    q: z.string().trim().min(2).max(200),
  }),
  get_job: aiJobLookupSchema,
  update_job: z.strictObject({
    jobId: edit.jobId, submissionId: edit.submissionId, expectedVersion: edit.expectedVersion,
    fields: z.strictObject({ title: edit.title, service: edit.service, description: edit.description })
      .partial().refine(fields => Object.values(fields).some(value => value !== undefined)),
  }),
};
export type AIJobEdit = z.infer<typeof aiJobInputs.update_job>;

export function aiJobLookupToolSchema(name?: keyof typeof aiJobInputs) {
  const schema = z.toJSONSchema(name ? aiJobInputs[name] : aiJobLookupSchema, { io: 'input' });
  delete schema.$schema;
  return { ...schema, type: 'object' as const, additionalProperties: false };
}
