'use client';

import { analyticsPath } from './analytics-paths';
import { analyticsOrigin } from './analytics-config';

export type AnalyticsEvent = 'create_account_click' | 'sign_up' | 'login';
type PendingEvent = { name: AnalyticsEvent; path: string | null; time: number };
const queueKey = 'salesmora.analytics.pending';
const maxAge = 30 * 60 * 1000;

export function analyticsAllowedOrigin(): boolean {
  if (typeof window === 'undefined') return false;
  if (process.env.NODE_ENV === 'production') return window.location.origin === analyticsOrigin;
  return process.env.NEXT_PUBLIC_ANALYTICS_LOCAL_TEST === '1' &&
    window.location.hostname === '127.0.0.1' && window.location.protocol === 'http:';
}

function isPendingEvent(value: unknown): value is PendingEvent {
  if (!value || typeof value !== 'object') return false;
  const entry = value as Record<string, unknown>;
  return (entry.name === 'create_account_click' || entry.name === 'sign_up' || entry.name === 'login') &&
    (entry.path === null || typeof entry.path === 'string' && analyticsPath(entry.path) === entry.path) &&
    typeof entry.time === 'number' && entry.time <= Date.now() && entry.time >= Date.now() - maxAge;
}

function pendingEvents(): PendingEvent[] {
  const value = sessionStorage.getItem(queueKey);
  if (!value) return [];
  const parsed: unknown = JSON.parse(value);
  return Array.isArray(parsed) ? parsed.filter(isPendingEvent).slice(-20) : [];
}

export function queueAnalyticsEvent(name: AnalyticsEvent): void {
  if (!analyticsAllowedOrigin()) return;
  try {
    const path = analyticsPath(window.location.pathname);
    if (!path && name !== 'sign_up') return;
    sessionStorage.setItem(queueKey, JSON.stringify([...pendingEvents(), { name, path, time: Date.now() }].slice(-20)));
  } catch (error) {
    console.warn('Unable to queue analytics event.', error);
  }
}

export function takePendingAnalyticsEvents(): PendingEvent[] {
  try {
    const events = pendingEvents();
    sessionStorage.removeItem(queueKey);
    return events;
  } catch (error) {
    console.warn('Unable to read analytics events.', error);
    return [];
  }
}
