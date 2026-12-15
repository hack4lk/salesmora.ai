import type { Knex } from 'knex';
import { captureIdSchema } from '@salesmora/contracts';
import { captureGmailConfiguration, captureGmailGlobalScope, captureGmailWorkspaceAllowed, googleCaptureProvider } from './gmail-provider';
import { refreshCaptureGmailGrant } from './gmail-refresh';
import { googleGmailSync } from './gmail-sync-provider';
import { openGmailEligibilityWindow, type GmailWorkerScope } from './gmail-sync-store';
import type { CaptureDeliveryAuthority } from './publication';

export function gmailWorkerScopes(env: Record<string, string | undefined>): GmailWorkerScope[] | null {
  if (env.CAPTURE_GMAIL_DELIVERY_ENABLED !== 'true') return [];
  if (captureGmailGlobalScope(env)) return null;
  const pairs = (env.CAPTURE_GMAIL_DELIVERY_SOURCES ?? '').split(',').map(value => value.trim());
  const grouped = new Map<string, string[]>();
  if (pairs.length > 100) throw Error('Invalid Gmail delivery scope.');
  for (const pair of pairs) {
    const [workspaceId, sourceId, extra] = pair.split(':');
    if (extra !== undefined || !captureIdSchema.safeParse(workspaceId).success || !captureIdSchema.safeParse(sourceId).success)
      throw Error('Invalid Gmail delivery scope.');
    const ids = grouped.get(workspaceId) ?? [];
    if (ids.includes(sourceId)) throw Error('Duplicate Gmail delivery source.');
    grouped.set(workspaceId, [...ids, sourceId]);
  }
  return [...grouped].map(([workspaceId, sourceIds]) => ({ workspaceId, sourceIds }));
}

/** Readiness includes drafts so initial publication does not depend on already being active. */
export async function discoverGmailWorkerScopes(db: Knex, afterWorkspaceId?: string): Promise<GmailWorkerScope[]> {
  const workspaces = await db('captureSources as s').join('workspaces as w', 'w.id', 's.workspaceId')
    .where('s.type', 'gmail').whereNot('s.status', 'archived')
    .whereNull('w.suspendedAt').whereNull('w.deletionRequestedAt')
    .whereExists(db('captureGmailAccounts as a').select('a.id')
      .join('captureGmailCredentials as c', function () {
        this.on('a.id', '=', 'c.accountId').andOn('a.workspaceId', '=', 'c.workspaceId').andOn('a.credentialGeneration', '=', 'c.generation');
      }).whereRaw('?? = ??', ['a.workspaceId', 's.workspaceId']).where('a.status', 'connected'))
    .modify(query => { if (afterWorkspaceId) query.where('s.workspaceId', '>', afterWorkspaceId); })
    .distinct<{ workspaceId: string }[]>('s.workspaceId').orderBy('s.workspaceId').limit(100);
  if (!workspaces.length) return [];
  const rows = await db('captureSources').where('type', 'gmail').whereNot('status', 'archived')
    .whereIn('workspaceId', workspaces.map(row => row.workspaceId))
    .select<{ workspaceId: string; id: string }[]>('workspaceId', 'id').orderBy('workspaceId').orderBy('id');
  const grouped = new Map<string, string[]>();
  for (const row of rows) {
    const ids = grouped.get(row.workspaceId) ?? [];
    ids.push(row.id); grouped.set(row.workspaceId, ids);
  }
  return [...grouped].map(([workspaceId, sourceIds]) => ({ workspaceId, sourceIds }));
}

export async function recordGmailWorkerReadiness(db: Knex, scopes: readonly GmailWorkerScope[]) {
  const rows = scopes.flatMap(scope => scope.sourceIds.map(sourceId => ({ workspaceId: scope.workspaceId, sourceId, checkedAt: db.raw('clock_timestamp()') })));
  if (rows.length) await db('captureGmailWorkerReadiness').insert(rows).onConflict(['workspaceId', 'sourceId']).merge(['checkedAt']);
}

export function gmailDeliveryAuthority(env: Record<string, string | undefined>): Pick<CaptureDeliveryAuthority, 'gmailReady' | 'gmailBaseline' | 'gmailOpen'> {
  const disabled = { gmailReady: async () => false };
  try {
    const scopes = gmailWorkerScopes(env);
    if (scopes?.length === 0) return disabled;
    const config = captureGmailConfiguration(env);
    if (!config) return disabled;
    const scopeFor = (workspaceId: string, sourceId: string) => {
      if (!captureGmailWorkspaceAllowed(config, workspaceId) || !captureIdSchema.safeParse(sourceId).success) return undefined;
      return scopes === null ? { workspaceId, sourceIds: [sourceId] }
        : scopes.find(scope => scope.workspaceId === workspaceId && scope.sourceIds.includes(sourceId));
    };
    return {
      async gmailReady(trx, workspaceId, sourceId, configuration) {
        if (!scopeFor(workspaceId, sourceId) || configuration.type !== 'gmail' || !configuration.connectionId) return false;
        if (!await trx.schema.hasTable('captureGmailWorkerReadiness')) return false;
        const ready = await trx('captureGmailWorkerReadiness').where({ workspaceId, sourceId })
          .whereRaw('"checkedAt" > clock_timestamp() - interval \'120 seconds\'').first('sourceId');
        if (!ready) return false;
        const account = await trx('captureGmailAccounts as a')
          .join('captureGmailCredentials as c', function () {
            this.on('a.id', '=', 'c.accountId').andOn('a.workspaceId', '=', 'c.workspaceId').andOn('a.credentialGeneration', '=', 'c.generation');
          })
          .where({ 'a.workspaceId': workspaceId, 'a.id': configuration.connectionId, 'a.status': 'connected', 'a.email': configuration.accountEmail })
          .first('a.id');
        return !!account;
      },
      async gmailBaseline(db, workspaceId, accountId) {
        const grant = await refreshCaptureGmailGrant(db, workspaceId, accountId, config, googleCaptureProvider(config));
        if (!grant.accessToken) throw Error('Gmail connection unavailable.');
        return (await googleGmailSync().profile(grant.accessToken)).historyId;
      },
      async gmailOpen(trx, workspaceId, sourceId, baseline) {
        const scope = scopeFor(workspaceId, sourceId);
        if (!scope) throw Error('Gmail delivery scope unavailable.');
        await openGmailEligibilityWindow(trx, scope, sourceId, baseline);
      },
    };
  } catch {
    return disabled;
  }
}
