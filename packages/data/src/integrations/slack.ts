import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import { z } from 'zod';

export const slackCallbackPath = '/api/integrations/slack/oauth/callback';
const teamId = /^[A-Z][A-Z0-9]+$/;
const secret = z.string().min(1).max(4096);
const attemptSchema = z.object({ workspaceId: z.uuid(), sessionId: secret, revision: z.uuid().nullable(),
  state: z.string().regex(/^[a-f0-9]{64}$/), expires: z.number() });
export type SlackAttempt = z.infer<typeof attemptSchema>;
export type SlackDeliveryConfig = { origin: string; key: Buffer };
export type SlackConfig = SlackDeliveryConfig & { clientId: string; clientSecret: string };

export function slackDeliveryConfig(env: NodeJS.ProcessEnv): SlackDeliveryConfig | null {
  if (env.SLACK_INTEGRATION_ENABLED !== 'true') return null;
  const origin = URL.parse(env.BETTER_AUTH_URL ?? '');
  const encoded = env.SLACK_INTEGRATION_ENCRYPTION_KEY ?? '', key = Buffer.from(encoded, 'base64');
  if (!origin || origin.protocol !== 'https:' || origin.username || origin.password || key.length !== 32 || key.toString('base64') !== encoded) return null;
  return { origin: origin.origin, key };
}
export function slackConfig(env: NodeJS.ProcessEnv): SlackConfig | null {
  const config = slackDeliveryConfig(env);
  const clientId = env.SLACK_CLIENT_ID ?? '', clientSecret = env.SLACK_CLIENT_SECRET ?? '';
  return config && /^\d+\.\d+$/.test(clientId) && secret.safeParse(clientSecret).success ? { ...config, clientId, clientSecret } : null;
}

function seal(config: SlackDeliveryConfig, purpose: string, value: unknown) {
  const iv = randomBytes(12), cipher = createCipheriv('aes-256-gcm', config.key, iv);
  cipher.setAAD(Buffer.from(JSON.stringify(['salesmora.slack', config.origin, purpose])));
  const encrypted = Buffer.concat([cipher.update(JSON.stringify(value)), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), encrypted]).toString('base64url');
}
function open(config: SlackDeliveryConfig, purpose: string, envelope: string): unknown {
  const encrypted = Buffer.from(envelope, 'base64url');
  const decipher = createDecipheriv('aes-256-gcm', config.key, encrypted.subarray(0, 12));
  decipher.setAAD(Buffer.from(JSON.stringify(['salesmora.slack', config.origin, purpose])));
  decipher.setAuthTag(encrypted.subarray(12, 28));
  return JSON.parse(Buffer.concat([decipher.update(encrypted.subarray(28)), decipher.final()]).toString('utf8'));
}

export function newSlackAttempt(config: SlackConfig, workspaceId: string, sessionId: string, revision: string | null) {
  const attempt = attemptSchema.parse({ workspaceId, sessionId, revision, state: randomBytes(32).toString('hex'), expires: Date.now() + 600_000 });
  return { attempt, cookie: seal(config, 'oauth-attempt', attempt) };
}
export function openSlackAttempt(config: SlackConfig, cookie: string, sessionId: string, state: string) {
  try {
    const attempt = attemptSchema.parse(open(config, 'oauth-attempt', cookie));
    if (attempt.expires > Date.now() && attempt.state === state && attempt.sessionId === sessionId) return attempt;
  } catch { /* Invalid or expired OAuth state. */ }
  return null;
}
export function slackConsentUrl(config: SlackConfig, attempt: SlackAttempt) {
  const url = new URL('https://slack.com/oauth/v2/authorize');
  url.search = new URLSearchParams({ client_id: config.clientId, scope: 'incoming-webhook', redirect_uri: config.origin + slackCallbackPath, state: attempt.state }).toString();
  return url.href;
}

function slackWebhook(value: unknown, expectedTeam?: string) {
  const url = URL.parse(secret.parse(value));
  const path = url?.pathname.match(/^\/services\/([A-Z][A-Z0-9]+)\/[A-Z0-9]+\/[\w-]+$/);
  if (!url || url.origin !== 'https://hooks.slack.com' || url.username || url.password || url.search || url.hash || !path ||
    (expectedTeam && path[1] !== expectedTeam)) throw new Error('Slack returned an invalid webhook.');
  return url.href;
}
export function sealSlackWebhook(config: SlackDeliveryConfig, workspaceId: string, url: string) {
  return seal(config, `workspace:${workspaceId}`, slackWebhook(url));
}
export function openSlackWebhook(config: SlackDeliveryConfig, workspaceId: string, envelope: string) {
  return slackWebhook(open(config, `workspace:${workspaceId}`, envelope));
}
export async function exchangeSlackCode(config: SlackConfig, code: string, request: typeof fetch = fetch) {
  const response = await request('https://slack.com/api/oauth.v2.access', {
    method: 'POST', redirect: 'error', signal: AbortSignal.timeout(7000),
    headers: { Authorization: `Basic ${Buffer.from(`${config.clientId}:${config.clientSecret}`).toString('base64')}`, 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ code: secret.parse(code), redirect_uri: config.origin + slackCallbackPath }),
  });
  if (!response.ok) throw new Error('Slack could not authorize this integration.');
  const { team, incoming_webhook: webhook } = z.object({ ok: z.literal(true), scope: z.string().refine(value => value.split(',').includes('incoming-webhook')),
    team: z.object({ id: z.string().regex(teamId), name: z.string().min(1).max(200) }),
    incoming_webhook: z.object({ channel: z.string().min(1).max(200), channel_id: z.string().regex(teamId), url: secret }),
  }).parse(await response.json());
  return { teamName: team.name, channelId: webhook.channel_id, channelName: webhook.channel, webhook: slackWebhook(webhook.url, team.id) };
}

export type SlackPostResult = { status: 'sent' } | { status: 'rate-limited'; delaySeconds: number } | { status: 'failed' | 'uncertain' | 'reconnect' };
export async function postSlackMessage(url: string, text: string, request: typeof fetch = fetch): Promise<SlackPostResult> {
  const endpoint = slackWebhook(url);
  try {
    const response = await request(endpoint, {
      method: 'POST', redirect: 'error', signal: AbortSignal.timeout(7000), headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text, unfurl_links: false, unfurl_media: false }),
    });
    if (response.status === 429) {
      const delay = Number(response.headers.get('Retry-After'));
      return { status: 'rate-limited', delaySeconds: Number.isSafeInteger(delay) && delay > 0 ? delay : 60 };
    }
    const body = (await response.text()).trim();
    if (response.status === 200 && body === 'ok') return { status: 'sent' };
    if ([401, 403, 404, 410].includes(response.status) || ['channel_is_archived', 'invalid_token', 'no_active_hooks'].includes(body)) return { status: 'reconnect' };
    return { status: response.status >= 500 || response.ok ? 'uncertain' : 'failed' };
  } catch { return { status: 'uncertain' }; }
}
