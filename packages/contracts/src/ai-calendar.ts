import { z } from 'zod';
import { jobDateSchema } from './job';

export const aiCalendarGrantsSchema = z.strictObject({
  'calendar.visits.detail': z.literal('enabled').optional(),
});

export const aiCalendarVisitRangeSchema = z.strictObject({
  from: jobDateSchema.describe('First workspace-local date, YYYY-MM-DD'),
  to: jobDateSchema.describe('Last workspace-local date, YYYY-MM-DD, inclusive'),
}).refine(({ from, to }) => {
  const days = (Date.parse(to) - Date.parse(from)) / 86_400_000;
  return days >= 0 && days <= 6;
}, { path: ['to'], message: 'Choose a range of one to seven calendar days.' });

export function aiCalendarVisitRangeToolSchema() {
  const schema = z.toJSONSchema(aiCalendarVisitRangeSchema, { io: 'input' });
  delete schema.$schema;
  return { ...schema, type: 'object' as const, additionalProperties: false };
}
