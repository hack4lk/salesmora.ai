import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto';
import { CodeChallengeMethod, OAuth2Client } from 'google-auth-library';
import { googleCalendarEventUrlSchema, type CalendarVisit } from '@salesmora/contracts';
import { z } from 'zod';

const api = 'https://www.googleapis.com/calendar/v3';
export const googleCalendarCallbackPath = '/api/integrations/google-calendar/oauth/callback';
const scopes = ['https://www.googleapis.com/auth/calendar.calendarlist.readonly', 'https://www.googleapis.com/auth/calendar.events'];
const secret = z.string().min(1).max(4096);
const attemptSchema = z.object({
  workspaceId: z.uuid(), sessionId: secret, state: z.string().regex(/^[0-9a-f]{64}$/),
  verifier: z.string().regex(/^[0-9a-f]{64}$/), revision: z.uuid().nullable(), expires: z.number(),
});
export type GoogleCalendarAttempt = z.infer<typeof attemptSchema>;
export type GoogleCalendarConfig = { origin: string; clientId: string; clientSecret: string; key: Buffer };

export function googleCalendarConfig(env: NodeJS.ProcessEnv): GoogleCalendarConfig | null {
  if (env.GOOGLE_CALENDAR_ENABLED !== 'true') return null;
  const origin = URL.parse(env.BETTER_AUTH_URL ?? '');
  const loopback = origin && ['127.0.0.1', 'localhost'].includes(origin.hostname);
  const clientId = env.GOOGLE_CALENDAR_CLIENT_ID ?? '', clientSecret = env.GOOGLE_CALENDAR_CLIENT_SECRET ?? '';
  const encoded = env.GOOGLE_CALENDAR_ENCRYPTION_KEY ?? '', key = Buffer.from(encoded, 'base64');
  if (!origin || origin.username || origin.password || (origin.protocol !== 'https:' && !(loopback && env.NODE_ENV !== 'production' && origin.protocol === 'http:')) ||
    !/^[\w.-]+\.apps\.googleusercontent\.com$/.test(clientId) || !clientSecret.trim() || key.length !== 32 || key.toString('base64') !== encoded) return null;
  return { origin: origin.origin, clientId, clientSecret, key };
}

function seal(config: GoogleCalendarConfig, purpose: string, value: unknown) {
  const iv = randomBytes(12), cipher = createCipheriv('aes-256-gcm', config.key, iv);
  cipher.setAAD(Buffer.from(JSON.stringify(['salesmora.google-calendar', config.origin, purpose])));
  const encrypted = Buffer.concat([cipher.update(JSON.stringify(value)), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), encrypted]).toString('base64url');
}
function open(config: GoogleCalendarConfig, purpose: string, envelope: string): unknown {
  const encrypted = Buffer.from(envelope, 'base64url');
  const decipher = createDecipheriv('aes-256-gcm', config.key, encrypted.subarray(0, 12));
  decipher.setAAD(Buffer.from(JSON.stringify(['salesmora.google-calendar', config.origin, purpose])));
  decipher.setAuthTag(encrypted.subarray(12, 28));
  return JSON.parse(Buffer.concat([decipher.update(encrypted.subarray(28)), decipher.final()]).toString('utf8'));
}
export function sealGoogleCalendarCredential(config: GoogleCalendarConfig, workspaceId: string, refreshToken: string) {
  return seal(config, `workspace:${workspaceId}`, secret.parse(refreshToken));
}
export function openGoogleCalendarCredential(config: GoogleCalendarConfig, workspaceId: string, envelope: string) {
  return secret.parse(open(config, `workspace:${workspaceId}`, envelope));
}
export function newGoogleCalendarAttempt(config: GoogleCalendarConfig, workspaceId: string, sessionId: string, revision: string | null) {
  const state = randomBytes(32).toString('hex'), verifier = randomBytes(32).toString('hex');
  const attempt = attemptSchema.parse({ workspaceId, sessionId, state, verifier, revision, expires: Date.now() + 600_000 });
  return { attempt, envelope: seal(config, 'oauth', attempt) };
}
export function openGoogleCalendarAttempt(config: GoogleCalendarConfig, envelope: string, sessionId: string, state: string) {
  try {
    const attempt = attemptSchema.parse(open(config, 'oauth', envelope));
    if (attempt.expires > Date.now() && attempt.sessionId === sessionId && attempt.state === state) return attempt;
  } catch { /* Reject invalid or previously encrypted attempts. */ }
  return null;
}

export class GoogleCalendarProviderError extends Error {
  constructor(readonly status?: number) { super('Google Calendar could not complete the request.'); }
}
function client(config: GoogleCalendarConfig) {
  const oauth = new OAuth2Client({ clientId: config.clientId, clientSecret: config.clientSecret, redirectUri: config.origin + googleCalendarCallbackPath });
  oauth.transporter.interceptors.request.add({ resolved: async options => ({
    ...options, fetchImplementation: globalThis.fetch, redirect: 'error', signal: AbortSignal.timeout(7000),
    timeout: 7000, retry: false, retryConfig: { retry: 0 }, maxRedirects: 0,
  }) });
  return oauth;
}
export function googleCalendarConsentUrl(config: GoogleCalendarConfig, attempt: GoogleCalendarAttempt) {
  return client(config).generateAuthUrl({
    access_type: 'offline', prompt: 'consent select_account', scope: scopes, state: attempt.state,
    code_challenge_method: CodeChallengeMethod.S256, code_challenge: createHash('sha256').update(attempt.verifier).digest('base64url'),
  });
}
export async function exchangeGoogleCalendarCode(config: GoogleCalendarConfig, attempt: GoogleCalendarAttempt, code: string) {
  const { tokens } = await client(config).getToken({ code: secret.parse(code), codeVerifier: attempt.verifier });
  if (!tokens.access_token) throw new GoogleCalendarProviderError(401);
  const granted = tokens.scope?.split(/\s+/) ?? (await client(config).getTokenInfo(tokens.access_token)).scopes;
  if (!scopes.every(scope => granted.includes(scope))) throw new GoogleCalendarProviderError(403);
  return secret.parse(tokens.refresh_token);
}
export async function googleCalendarAccessToken(config: GoogleCalendarConfig, workspaceId: string, credential: string) {
  const oauth = client(config);
  oauth.setCredentials({ refresh_token: openGoogleCalendarCredential(config, workspaceId, credential) });
  try { return secret.parse((await oauth.refreshAccessToken()).credentials.access_token); }
  catch (error) {
    const failure = error as { response?: { data?: { error?: string }; status?: number } };
    throw new GoogleCalendarProviderError(failure.response?.data?.error === 'invalid_grant' ? 401 : failure.response?.status);
  }
}
async function googleRequest(token: string, path: string, body?: object) {
  const options: RequestInit & { cache: 'no-store' } = {
    method: body ? 'POST' : 'GET', redirect: 'error', cache: 'no-store', signal: AbortSignal.timeout(7000),
    headers: { Authorization: `Bearer ${token}`, ...(body ? { 'Content-Type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  };
  const response = await fetch(api + path, options);
  if (!response.ok) throw new GoogleCalendarProviderError(response.status);
  return response.json() as Promise<unknown>;
}
const calendar = z.object({ id: z.string().min(1).max(1024), summary: z.string().max(1024), accessRole: z.string(), deleted: z.boolean().optional() });
function writable(value: z.infer<typeof calendar>) {
  return !value.deleted && ['writer', 'owner', 'writerWithoutPrivateAccess'].includes(value.accessRole);
}
export async function listGoogleCalendarDestinations(token: string) {
  const schema = z.object({ items: z.array(calendar).default([]), nextPageToken: z.string().optional() });
  const result: { id: string; label: string }[] = [];
  const seen = new Set<string>();
  let pageToken: string | undefined;
  do {
    const query = new URLSearchParams({ minAccessRole: 'writerWithoutPrivateAccess', maxResults: '250' });
    if (pageToken) query.set('pageToken', pageToken);
    const page = schema.parse(await googleRequest(token, '/users/me/calendarList?' + query));
    result.push(...page.items.filter(writable).map(item => ({ id: item.id, label: item.summary || 'Unnamed calendar' })));
    pageToken = page.nextPageToken;
    if (pageToken && (seen.has(pageToken) || seen.size >= 9)) throw new GoogleCalendarProviderError();
    if (pageToken) seen.add(pageToken);
  } while (pageToken);
  return result;
}
export async function verifyGoogleCalendarDestination(token: string, id: string) {
  const result = calendar.parse(await googleRequest(token, '/users/me/calendarList/' + encodeURIComponent(id)));
  if (!writable(result) || result.id !== id) throw new GoogleCalendarProviderError(403);
  return result.summary || 'Unnamed calendar';
}

export function googleCalendarVisitEvent(origin: string, workspaceId: string, calendarId: string, visit: CalendarVisit) {
  if (!visit.scheduledDate) throw new Error('A Google Calendar event requires a scheduled visit.');
  const id = createHash('sha256').update(JSON.stringify([workspaceId, visit.id, calendarId])).digest('hex');
  const link = new URL('/calendar', origin);
  link.search = new URLSearchParams({ workspace: workspaceId, visit: visit.id, date: visit.scheduledDate }).toString();
  const numbers = visit.records.map(record => record.number).join(' / ');
  const on = visit.scheduledDate;
  const [starts, ends] = visit.arrivalWindow?.split('-') ?? [];
  const timed = (time: string) => ({ dateTime: `${on}T${time}:00`, timeZone: visit.timezone });
  const tomorrow = new Date(Date.parse(`${on}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10);
  const planned = visit.workStartsAt && visit.workEndsAt ? {
    start: { dateTime: visit.workStartsAt, timeZone: visit.workTimezone ?? visit.timezone },
    end: { dateTime: visit.workEndsAt, timeZone: visit.workTimezone ?? visit.timezone },
  } : undefined;
  return {
    id, summary: `${visit.title}${numbers ? ` · ${numbers}` : ''}${planned || starts ? '' : ' · Time TBD'}`,
    description: link.href, ...(planned ?? { start: starts ? timed(starts) : { date: on }, end: ends ? timed(ends) : { date: tomorrow } }),
    extendedProperties: { private: { salesmoraVisit: id } },
  };
}
export async function addGoogleCalendarVisit(token: string, calendarId: string, event: ReturnType<typeof googleCalendarVisitEvent>) {
  const path = `/calendars/${encodeURIComponent(calendarId)}/events`;
  let raw: unknown;
  try { raw = await googleRequest(token, path + '?sendUpdates=none', event); }
  catch (error) {
    if (!(error instanceof GoogleCalendarProviderError) || error.status !== 409) throw error;
    raw = await googleRequest(token, `${path}/${event.id}`);
  }
  const result = z.object({ id: z.string(), status: z.string().optional(), htmlLink: googleCalendarEventUrlSchema,
    extendedProperties: z.object({ private: z.object({ salesmoraVisit: z.string() }) }) }).parse(raw);
  if (result.id !== event.id || result.extendedProperties.private.salesmoraVisit !== event.id || result.status === 'cancelled') throw new GoogleCalendarProviderError();
  return result.htmlLink;
}
