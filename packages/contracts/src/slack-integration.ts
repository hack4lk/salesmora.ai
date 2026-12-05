import { z } from 'zod';

export const slackAlertKinds = ['captured-lead', 'google-calendar-failed', 'visit-changed', 'lead-unassigned', 'intake-waiting', 'invoice-email-failed'] as const;
export type SlackAlertKind = (typeof slackAlertKinds)[number];
export const defaultSlackAlerts: readonly SlackAlertKind[] = ['captured-lead', 'google-calendar-failed'];

const destinationId = z.string().regex(/^[A-Z][A-Z0-9]+$/).max(100);
const alerts = z.array(z.enum(slackAlertKinds)).max(slackAlertKinds.length)
  .refine(kinds => new Set(kinds).size === kinds.length);

export const slackSettingsCommand = z.union([
  z.object({ type: z.enum(['disable', 'disconnect']) }).strict(),
  z.object({ type: z.literal('test'), values: z.object({ destinationId }).strict() }).strict(),
  z.object({ type: z.literal('enable'), values: z.object({ destinationId, slackAlerts: alerts.optional() }).strict() }).strict(),
  z.object({ type: z.literal('save'), values: z.object({ destinationId, slackAlerts: alerts }).strict() }).strict(),
  z.object({ type: z.literal('retry'), deliveryId: z.uuid() }).strict(),
]);
