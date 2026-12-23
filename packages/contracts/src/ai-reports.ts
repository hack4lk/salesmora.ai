import { z } from 'zod';
import { leadReportQuerySchema } from './reports/leads';

export const aiReportsGrantsSchema = z.strictObject({
  'reports.leads.intake.detail': z.literal('enabled').optional(),
  'reports.leads.export': z.enum(['workspace', 'assigned']).optional(),
});

const intake = leadReportQuerySchema.options[0].shape;
export const aiLeadIntakeReportSchema = z.strictObject({
  period: intake.period.refine(({ from, to }) => Date.parse(to) - Date.parse(from) < 90 * 86_400_000, {
    message: 'Choose at most 90 calendar dates.',
  }),
  ...intake.filters.pick({ stages: true, sources: true }).partial().shape,
});

export function aiLeadIntakeReportToolSchema() {
  const schema = z.toJSONSchema(aiLeadIntakeReportSchema, { io: 'input' });
  delete schema.$schema;
  return { ...schema, type: 'object' as const, additionalProperties: false };
}
