import { describe, expect, it } from 'vitest';
import { legalGateExempt } from './legal-gate-paths';

describe('legal gate route exceptions', () => {
  it('keeps public services and the approved account actions available', () => {
    for (const [path, method] of [
      ['/terms', 'GET'], ['/api/stripe/webhook', 'POST'], ['/api/public/invoices/token/response', 'POST'],
      ['/api/service-reminders/unsubscribe', 'POST'], ['/api/account/delete', 'POST'],
      ['/api/billing/plan', 'POST'], ['/api/workspace-exports/id/download', 'GET'],
      ['/legal-acceptance', 'GET'], ['/legal-documents/id', 'GET'], ['/legal-changes/change/documents/document', 'GET'], ['/api/auth/sign-out', 'POST'],
      ['/api/legal/status', 'GET'], ['/cascade-layers.css', 'GET'],
      ['/change-email/confirm', 'POST'],
    ]) expect(legalGateExempt(path, method)).toBe(true);
  });
  it('does not exempt protected data, neighboring paths, or unsupported account methods', () => {
    for (const [path, method] of [
      ['/api/chat/turns', 'POST'], ['/api/leads', 'GET'], ['/home', 'GET'],
      ['/api/account/delete', 'GET'], ['/settings/account/other', 'GET'],
      ['/api/workspace-exports/id/download', 'POST'], ['/api/auth/update-user', 'POST'],
      ['/api/billing/checkout', 'POST'], ['/api/publicity', 'GET'],
      ['/api/legal/status', 'POST'], ['/legal-changes/change/documents/document', 'POST'],
      ['/legal-changes/change/documents/document/extra', 'GET'],
    ]) expect(legalGateExempt(path, method)).toBe(false);
  });
});
