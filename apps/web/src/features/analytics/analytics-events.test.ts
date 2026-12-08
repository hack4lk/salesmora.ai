import { afterEach, describe, expect, it, vi } from 'vitest';
import { queueAnalyticsEvent, takePendingAnalyticsEvents } from './analytics-events';

function browser(origin: string, pathname: string) {
  const values = new Map<string, string>();
  vi.stubGlobal('window', { location: { origin, pathname } });
  vi.stubGlobal('sessionStorage', {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => values.set(key, value),
    removeItem: (key: string) => values.delete(key),
  });
  return values;
}

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe('analytics event queue', () => {
  it('stores a route template, not the customer identifier, and consumes the event once', () => {
    vi.stubEnv('NODE_ENV', 'production');
    const values = browser('https://salesmora.ai', '/customers/private-customer');
    queueAnalyticsEvent('login');
    expect([...values.values()].join()).not.toContain('private-customer');
    expect(takePendingAnalyticsEvents()).toMatchObject([{ name: 'login', path: '/customers/[customerId]' }]);
    expect(takePendingAnalyticsEvents()).toEqual([]);
  });

  it('defers invitation registration without storing its sensitive path', () => {
    vi.stubEnv('NODE_ENV', 'production');
    const values = browser('https://salesmora.ai', '/accept-invitation');
    queueAnalyticsEvent('login');
    queueAnalyticsEvent('sign_up');
    expect([...values.values()].join()).not.toContain('invitation');
    expect(takePendingAnalyticsEvents()).toMatchObject([{ name: 'sign_up', path: null }]);
  });

  it('does not queue events for staging or expired and untrusted entries', () => {
    vi.stubEnv('NODE_ENV', 'production');
    const values = browser('https://staging.salesmora.ai', '/login');
    queueAnalyticsEvent('login');
    expect(values.size).toBe(0);
    values.set('salesmora.analytics.pending', JSON.stringify([
      { name: 'login', path: '/customers/private', time: Date.now() },
      { name: 'login', path: '/login', time: Date.now() - 31 * 60 * 1000 },
      { name: 'untrusted', path: '/login', time: Date.now() },
    ]));
    expect(takePendingAnalyticsEvents()).toEqual([]);
  });
});
