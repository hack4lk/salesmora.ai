import { afterEach, describe, expect, it, vi } from 'vitest';
import type { CalendarVisit } from '@salesmora/contracts';
import { addGoogleCalendarVisit, exchangeGoogleCalendarCode, googleCalendarConfig, googleCalendarConsentUrl, googleCalendarVisitEvent, listGoogleCalendarDestinations,
  newGoogleCalendarAttempt, openGoogleCalendarAttempt, openGoogleCalendarCredential, sealGoogleCalendarCredential } from './google-calendar';

const workspace = '00000000-0000-4000-8000-000000000001';
const visit: CalendarVisit = {
  id: '00000000-0000-4000-8000-000000000002', scheduledDate: '2026-12-31', arrivalWindow: '09:00-11:00', timezone: 'America/New_York',
  title: 'Fictional Google Calendar integration test visit', customerName: 'Private customer', location: 'Private address', nextStep: null, crew: [],
  records: [{ id: '00000000-0000-4000-8000-000000000003', type: 'job', number: 'J-1042', title: 'Private job title', status: 'scheduled' }],
  waiting: false, canReschedule: true, revision: 'visit revision', completionDeadline: null, review: null,
};
const origin = 'http://localhost:3000';
const env = { GOOGLE_CALENDAR_ENABLED: 'true', GOOGLE_CALENDAR_CLIENT_ID: 'example.apps.googleusercontent.com',
  GOOGLE_CALENDAR_CLIENT_SECRET: 'secret', GOOGLE_CALENDAR_ENCRYPTION_KEY: Buffer.alloc(32, 1).toString('base64'), BETTER_AUTH_URL: origin };
const config = googleCalendarConfig(env)!;
afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); });

describe('Google Calendar connection', () => {
  it('requires explicit server configuration and HTTPS outside development loopback', () => {
    expect(googleCalendarConfig({ ...env, GOOGLE_CALENDAR_ENABLED: 'false' })).toBeNull();
    expect(googleCalendarConfig({ ...env, BETTER_AUTH_URL: 'http://salesmora.example' })).toBeNull();
    expect(googleCalendarConfig({ ...env, NODE_ENV: 'production' })).toBeNull();
    expect(config.origin).toBe(origin);
  });
  it('binds encrypted OAuth attempts to session, state and expiry and requests only Calendar scopes', () => {
    vi.useFakeTimers();
    const { attempt, envelope } = newGoogleCalendarAttempt(config, workspace, 'session-1', null);
    expect(openGoogleCalendarAttempt(config, envelope, 'session-1', attempt.state)).toEqual(attempt);
    expect(openGoogleCalendarAttempt(config, envelope, 'session-2', attempt.state)).toBeNull();
    expect(openGoogleCalendarAttempt(config, envelope, 'session-1', 'different')).toBeNull();
    const url = new URL(googleCalendarConsentUrl(config, attempt));
    expect(url.origin).toBe('https://accounts.google.com');
    expect(url.searchParams.get('code_challenge_method')).toBe('S256');
    expect(url.searchParams.get('redirect_uri')).toBe(origin + '/api/integrations/google-calendar/oauth/callback');
    expect(url.searchParams.get('scope')?.split(' ')).toEqual([
      'https://www.googleapis.com/auth/calendar.calendarlist.readonly', 'https://www.googleapis.com/auth/calendar.events',
    ]);
    vi.advanceTimersByTime(600001);
    expect(openGoogleCalendarAttempt(config, envelope, 'session-1', attempt.state)).toBeNull();
  });
  it('encrypts refresh credentials for one workspace', () => {
    const ciphertext = sealGoogleCalendarCredential(config, workspace, 'refresh-token');
    expect(ciphertext).not.toContain('refresh-token');
    expect(openGoogleCalendarCredential(config, workspace, ciphertext)).toBe('refresh-token');
    expect(() => openGoogleCalendarCredential(config, visit.id, ciphertext)).toThrow();
  });
  it('exchanges an OAuth code and rejects a partially granted approval', async () => {
    const { attempt } = newGoogleCalendarAttempt(config, workspace, 'session-1', null);
    const scope = new URL(googleCalendarConsentUrl(config, attempt)).searchParams.get('scope');
    const tokens = { access_token: 'access-token', refresh_token: 'refresh-token', token_type: 'Bearer', expires_in: 3600 };
    vi.stubGlobal('fetch', vi.fn().mockResolvedValueOnce(Response.json({ ...tokens, scope }))
      .mockResolvedValueOnce(Response.json({ ...tokens, scope: 'https://www.googleapis.com/auth/calendar.calendarlist.readonly' })));
    await expect(exchangeGoogleCalendarCode(config, attempt, 'authorization-code')).resolves.toBe('refresh-token');
    await expect(exchangeGoogleCalendarCode(config, attempt, 'authorization-code')).rejects.toMatchObject({ status: 403 });
  });
  it('paginates writable calendar choices and drops reader and deleted entries', async () => {
    const fetch = vi.fn().mockResolvedValueOnce(Response.json({ nextPageToken: 'next', items: [
      { id: 'one', summary: 'Dispatch', accessRole: 'writer' }, { id: 'read', summary: 'Read only', accessRole: 'reader' },
    ] })).mockResolvedValueOnce(Response.json({ items: [
      { id: 'two', summary: 'Operations', accessRole: 'owner' }, { id: 'deleted', summary: 'Deleted', accessRole: 'owner', deleted: true },
    ] }));
    vi.stubGlobal('fetch', fetch);
    expect(await listGoogleCalendarDestinations('access-token')).toEqual([{ id: 'one', label: 'Dispatch' }, { id: 'two', label: 'Operations' }]);
    expect(fetch.mock.calls[1][0]).toContain('pageToken=next');
  });
});

describe('Google Calendar visit export', () => {
  it('uses the visit title followed by its reference and shares the local visit time', () => {
    const event = googleCalendarVisitEvent(origin, workspace, 'selected', visit);
    expect(event.id).toMatch(/^[0-9a-f]{64}$/);
    expect(googleCalendarVisitEvent(origin, workspace, 'selected', { ...visit, arrivalWindow: '14:00-16:00' }).id).toBe(event.id);
    expect(googleCalendarVisitEvent(origin, workspace, 'another', visit).id).not.toBe(event.id);
    expect(event.start).toEqual({ dateTime: '2026-12-31T09:00:00', timeZone: 'America/New_York' });
    expect(event.end).toEqual({ dateTime: '2026-12-31T11:00:00', timeZone: 'America/New_York' });
    expect(event.summary).toBe('Fictional Google Calendar integration test visit · J-1042');
    expect(JSON.stringify(event)).not.toMatch(/Private|attendees|location/);
    expect(new URL(event.description).searchParams.get('visit')).toBe(visit.id);
  });
  it('sets an exclusive end date for date-only visits and rejects unscheduled visits', () => {
    const event = googleCalendarVisitEvent(origin, workspace, 'selected', { ...visit, arrivalWindow: null });
    expect(event).toMatchObject({ start: { date: '2026-12-31' }, end: { date: '2027-01-01' } });
    expect(event.summary).toBe('Fictional Google Calendar integration test visit · J-1042 · Time TBD');
    expect(() => googleCalendarVisitEvent(origin, workspace, 'selected', { ...visit, scheduledDate: null })).toThrow();
  });
  it('uses the saved work instants and work time zone when available', () => {
    const event = googleCalendarVisitEvent(origin, workspace, 'selected', {
      ...visit, arrivalWindow: null, workStartsAt: '2026-12-31T17:00:00.000Z', workEndsAt: '2026-12-31T18:00:00.000Z', workTimezone: 'America/Chicago',
    });
    expect(event.start).toEqual({ dateTime: '2026-12-31T17:00:00.000Z', timeZone: 'America/Chicago' });
    expect(event.summary).not.toContain('Time TBD');
  });
  it('recovers a prior event on conflict without creating a second event', async () => {
    const event = googleCalendarVisitEvent(origin, workspace, 'selected', visit);
    const url = 'https://www.google.com/calendar/event?eid=example';
    const fetch = vi.fn().mockResolvedValueOnce(Response.json({}, { status: 409 }))
      .mockResolvedValueOnce(Response.json({ ...event, status: 'confirmed', htmlLink: url }));
    vi.stubGlobal('fetch', fetch);
    expect(await addGoogleCalendarVisit('access-token', 'selected', event)).toBe(url);
    expect(fetch.mock.calls[0]).toEqual([expect.stringContaining('sendUpdates=none'), expect.objectContaining({ method: 'POST' })]);
    expect(fetch.mock.calls[1]).toEqual([expect.stringMatching(new RegExp(`/events/${event.id}$`)), expect.objectContaining({ method: 'GET' })]);
  });
  it('refuses a conflict response belonging to an unrelated event', async () => {
    const event = googleCalendarVisitEvent(origin, workspace, 'selected', visit);
    vi.stubGlobal('fetch', vi.fn().mockResolvedValueOnce(Response.json({}, { status: 409 }))
      .mockResolvedValueOnce(Response.json({ ...event, extendedProperties: { private: { salesmoraVisit: 'unrelated' } }, htmlLink: 'https://calendar.google.com/calendar/event?eid=another' })));
    await expect(addGoogleCalendarVisit('access-token', 'selected', event)).rejects.toThrow();
  });
});
