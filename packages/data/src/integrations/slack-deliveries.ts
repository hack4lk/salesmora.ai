import { randomUUID } from 'node:crypto';
import { type CalendarScheduleSnapshot, type SlackAlertKind } from '@salesmora/contracts';
import { calendarWorkTimeSummary } from '@salesmora/domain';
import type { Knex } from 'knex';
import { workspaceEntitlements } from '../billing/entitlements';
import { openSlackWebhook, postSlackMessage, slackDeliveryConfig, type SlackDeliveryConfig, type SlackPostResult } from './slack';

export const slackConnections = 'workspaceSlackConnections';
export const slackDeliveries = 'slackIntegrationDeliveries';
export type SlackConnection = {
  workspaceId: string; revision: string; credential: string; teamName: string; channelId: string; channelName: string;
  enabled: boolean; reconnect: boolean; lastTestAt: Date | null; retryAfter: Date | null;
  alertKinds: SlackAlertKind[];
};
type Alert =
  | { kind: 'captured-lead' | 'lead-unassigned'; sourceKey: string; reference: string; leadId: string }
  | { kind: 'invoice-email-failed'; sourceKey: string; reference: string; recordId: string }
  | { kind: 'google-calendar-failed' | 'visit-changed' | 'intake-waiting'; sourceKey: string; reference: string };
type Delivery = Alert & { id: string; workspaceId: string; connectionRevision: string; attempts: number; status: string };
const maxAttempts = 5;
const minute = 60_000;
const intakeBatchMs = 5 * minute;
export const slackAlertTitles: Record<SlackAlertKind, string> = {
  'captured-lead': 'New captured lead',
  'google-calendar-failed': 'Integration delivery issue · Google Calendar',
  'visit-changed': 'Last-minute visit change',
  'lead-unassigned': 'Captured lead still unassigned',
  'intake-waiting': 'Intake needs review',
  'invoice-email-failed': 'Invoice email delivery failed',
};

async function enqueue(trx: Knex.Transaction, workspaceId: string, alert: Alert, availableAt?: Date) {
  const connection = await trx<SlackConnection>(slackConnections).where({ workspaceId, enabled: true, reconnect: false }).first('revision', 'alertKinds');
  if (!connection?.alertKinds.includes(alert.kind) || (await workspaceEntitlements(trx, workspaceId)).plan.id === 'free') return;
  await trx(slackDeliveries).insert({ id: randomUUID(), workspaceId, connectionRevision: connection.revision, ...alert, ...(availableAt && { availableAt }) })
    .onConflict(['workspaceId', 'kind', 'sourceKey']).ignore();
}
export async function enqueueSlackCapturedLead(trx: Knex.Transaction, workspaceId: string, leadId: string) {
  if (!slackDeliveryConfig(process.env)) return;
  const lead = await trx('leads').where({ workspaceId, id: leadId }).first<{ leadNumber: number; ownerId: string | null; createdAt: Date }>('leadNumber', 'ownerId', 'createdAt');
  if (!lead) return;
  const details = { sourceKey: leadId, leadId, reference: `LD-${String(lead.leadNumber).padStart(4, '0')}` };
  await enqueue(trx, workspaceId, { kind: 'captured-lead', ...details });
  if (!lead.ownerId) await enqueue(trx, workspaceId, { kind: 'lead-unassigned', ...details }, new Date(lead.createdAt.getTime() + 30 * minute));
}
export async function enqueueSlackGoogleCalendarIssue(trx: Knex.Transaction, workspaceId: string, sourceKey: string, numbers: readonly string[]) {
  if (!slackDeliveryConfig(process.env)) return;
  await enqueue(trx, workspaceId, { kind: 'google-calendar-failed', sourceKey, reference: numbers.join(' / ') || 'Scheduled visit' });
}

export async function enqueueSlackIntakeReview(trx: Knex.Transaction, workspaceId: string) {
  if (!slackDeliveryConfig(process.env)) return;
  const { rows: [{ now }] } = await trx.raw<{ rows: { now: Date }[] }>('SELECT now() AS now');
  const batchEnd = (Math.floor(now.getTime() / intakeBatchMs) + 1) * intakeBatchMs;
  await enqueue(trx, workspaceId, { kind: 'intake-waiting', sourceKey: String(batchEnd), reference: 'Intake Review' }, new Date(batchEnd + 60 * minute));
}

export async function enqueueSlackInvoiceEmailFailure(trx: Knex.Transaction, workspaceId: string, invoiceId: string, deliveryId: string) {
  if (!slackDeliveryConfig(process.env)) return;
  const invoice = await trx('invoiceIssuances').where({ workspaceId, invoiceId }).first('number');
  if (invoice) await enqueue(trx, workspaceId, {
    kind: 'invoice-email-failed', sourceKey: deliveryId, recordId: invoiceId,
    reference: `INV-${String(invoice.number).padStart(4, '0')}`,
  });
}

export async function enqueueSlackVisitChange(trx: Knex.Transaction, workspaceId: string, sourceKey: string, timezone: string,
  before: CalendarScheduleSnapshot, after: CalendarScheduleSnapshot) {
  if (!slackDeliveryConfig(process.env) || !before.scheduledDate) return;
  if (before.scheduledDate === after.scheduledDate && before.arrivalWindow === after.arrivalWindow &&
    (before.workTime?.startTime ?? null) === (after.workTime?.startTime ?? null) &&
    (before.workTime?.durationMinutes ?? null) === (after.workTime?.durationMinutes ?? null)) return;
  const start = before.workTime?.startTime ?? before.arrivalWindow?.split('-')[0] ?? null;
  const zone = before.workTimezone ?? timezone;
  const { rows: [{ urgent }] } = await trx.raw<{ rows: { urgent: boolean }[] }>(
    `SELECT CASE WHEN ?::time IS NULL THEN ?::date BETWEEN (now() AT TIME ZONE ?)::date
      AND ((now() + interval '24 hours') AT TIME ZONE ?)::date
      ELSE ((?::date + ?::time) AT TIME ZONE ?) BETWEEN now() AND now() + interval '24 hours' END AS urgent`,
    [start, before.scheduledDate, zone, zone, before.scheduledDate, start, zone]);
  if (!urgent) return;
  const schedule = (value: CalendarScheduleSnapshot) =>
    [value.scheduledDate, calendarWorkTimeSummary(value.workTime)?.range ?? value.arrivalWindow, value.workTimezone ?? timezone].filter(Boolean).join(' ');
  const reference = after.scheduledDate ? `${schedule(before)} → ${schedule(after)}` : `Canceled · ${schedule(before)}`;
  await enqueue(trx, workspaceId, { kind: 'visit-changed', sourceKey, reference });
}

export function slackAlertText(origin: string, workspaceId: string, alert: Alert) {
  const paths: Record<SlackAlertKind, string> = {
    'captured-lead': '/leads', 'lead-unassigned': '/leads', 'google-calendar-failed': '/integrations',
    'visit-changed': '/calendar', 'intake-waiting': '/intake', 'invoice-email-failed': '/invoices',
  };
  const recordId = 'leadId' in alert ? alert.leadId : 'recordId' in alert ? alert.recordId : undefined;
  const url = new URL(paths[alert.kind] + (recordId ? `/${encodeURIComponent(recordId)}` : ''), origin);
  url.searchParams.set('workspace', workspaceId);
  if (alert.kind === 'google-calendar-failed') url.searchParams.set('integration', 'google-calendar');
  const reference = alert.reference.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
  return `${slackAlertTitles[alert.kind]} · ${reference}\n<${url.href.replaceAll('&', '&amp;')}|Open in SalesMora>`;
}

async function currentAlert(trx: Knex.Transaction, delivery: Delivery): Promise<Alert | undefined> {
  const { workspaceId, kind } = delivery;
  if (kind === 'captured-lead' || kind === 'lead-unassigned') {
    const lead = await trx('leads').where({ workspaceId, id: delivery.leadId }).whereNull('archivedAt').first('ownerId');
    if (!lead || (kind === 'lead-unassigned' && lead.ownerId)) return undefined;
  } else if (kind === 'intake-waiting') {
    const end = Number(delivery.sourceKey);
    const row = await trx('intakeItems').where({ workspaceId, status: 'awaiting' })
      .where('createdAt', '>=', new Date(end - intakeBatchMs)).where('createdAt', '<', new Date(end)).count('* as count').first();
    const count = Number(row?.count ?? 0);
    if (!count) return undefined;
    return { ...delivery, reference: `${count} ${count === 1 ? 'item' : 'items'} waiting` };
  }
  return delivery;
}

/** A committed claim makes a worker crash during POST an uncertain outcome, never an automatic retry. */
export async function processSlackDelivery(db: Knex, config: SlackDeliveryConfig, send = postSlackMessage) {
  const claimed = await db.transaction(async trx => {
    const expired = await trx(slackDeliveries).where({ status: 'sending' })
      .where('startedAt', '<', new Date(Date.now() - 90_000)).orderBy('startedAt').limit(25).forUpdate().skipLocked().pluck('id');
    if (expired.length) await trx(slackDeliveries).whereIn('id', expired).update({ status: 'uncertain', failure: 'uncertain' });
    const row = await trx<Delivery>(slackDeliveries).where({ status: 'queued' }).where('availableAt', '<=', trx.fn.now())
      .orderBy(['availableAt', 'id']).forUpdate().skipLocked().first();
    if (!row) return undefined;
    const attempts = row.attempts + 1;
    await trx(slackDeliveries).where({ id: row.id }).update({ status: 'sending', startedAt: trx.fn.now(), attempts });
    return { ...row, attempts };
  });
  if (!claimed) return;
  await db.transaction(async trx => {
    const workspaceId = claimed.workspaceId;
    const workspace = await trx('workspaces').where({ id: workspaceId }).whereNull('deletionRequestedAt').whereNull('suspendedAt').forUpdate().first('id');
    const delivery = trx(slackDeliveries).where({ workspaceId, id: claimed.id, status: 'sending', attempts: claimed.attempts });
    if (!await delivery.clone().forUpdate().first('id')) return;
    const connection = await trx<SlackConnection>(slackConnections).where({ workspaceId, revision: claimed.connectionRevision, enabled: true, reconnect: false }).first();
    const alert = workspace && connection?.alertKinds.includes(claimed.kind) && (await workspaceEntitlements(trx, workspaceId)).plan.id !== 'free'
      ? await currentAlert(trx, claimed) : undefined;
    if (!connection || !alert) {
      await delivery.update({ status: 'cancelled' });
      return;
    }
    if (connection.retryAfter && new Date(connection.retryAfter).getTime() > Date.now()) {
      await delivery.update({ status: 'queued', attempts: claimed.attempts - 1, availableAt: connection.retryAfter, startedAt: null });
      return;
    }
    let webhook: string | undefined;
    try { webhook = openSlackWebhook(config, workspaceId, connection.credential); } catch { /* The admin must reconnect an unreadable credential. */ }
    const result: SlackPostResult = webhook
      ? await send(webhook, slackAlertText(config.origin, workspaceId, alert)).catch(() => ({ status: 'uncertain' as const }))
      : { status: 'reconnect' };
    if (result.status === 'rate-limited' && result.delaySeconds <= 86_400 * 30) {
      const retryAfter = new Date(Date.now() + result.delaySeconds * 1000);
      await trx(slackConnections).where({ workspaceId, revision: connection.revision }).update({ retryAfter });
      if (claimed.attempts < maxAttempts) {
        await delivery.update({ status: 'queued', availableAt: retryAfter, failure: 'rate-limited' });
        return;
      }
    }
    if (result.status === 'sent') {
      await delivery.update({ status: 'sent', sentAt: trx.fn.now(), failure: null });
    } else {
      await delivery.update({ status: result.status === 'uncertain' ? 'uncertain' : 'failed', failure: result.status });
      if (result.status === 'reconnect') await trx(slackConnections).where({ workspaceId, revision: connection.revision }).update({ reconnect: true });
    }
  });
}
