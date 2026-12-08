import { describe, expect, it } from 'vitest';
import { analyticsPath } from './analytics-paths';

describe('analytics paths', () => {
  it.each([
    ['/', '/'], ['/register', '/register'], ['/leads/new', '/leads/new'],
    ['/customers/person@example.com', '/customers/[customerId]'],
    ['/invoices/secret-id/payment', '/invoices/[invoiceId]/payment'],
    ['/workflows/services/secret-id', '/workflows/services/[workflowId]'],
  ])('returns only an approved template for %s', (path, expected) => {
    expect(analyticsPath(path)).toBe(expected);
  });

  it.each([
    '/accept-invitation', '/reset-password', '/verify-email', '/change-email/confirm',
    '/e/secret', '/i/secret', '/f/secret', '/embed/secret',
    '/visit-reminders/unsubscribe', '/workspace-exports/secret',
    '/login?token=secret', '/login#secret', '/customers/%2Fsecret',
    '/unknown', '//example.com', '/customers/id/unknown',
  ])('does not track sensitive, malformed, or unrecognized paths: %s', path => {
    expect(analyticsPath(path)).toBeNull();
  });
});
