import { describe, expect, it } from 'vitest';
import { renderLegalChangeEmail } from './legal-change';

const changeId = '00000000-0000-4000-8000-000000000001';
const termsDocumentId = '00000000-0000-4000-8000-000000000002';
const privacyDocumentId = '00000000-0000-4000-8000-000000000003';
const notice = { changeId, termsDocumentId, privacyDocumentId, effectiveAt: new Date('2027-01-15T12:00:00Z'), mode: 'normal' as const };

describe('legal change notice email', () => {
  it('links each changed document in text and HTML and describes the date as provisional', () => {
    const email = renderLegalChangeEmail(notice, 'https://salesmora.ai');
    for (const id of [termsDocumentId, privacyDocumentId]) {
      const link = `https://salesmora.ai/legal-changes/${changeId}/documents/${id}`;
      expect(email.text).toContain(link);
      expect(email.html).toContain(`href="${link}"`);
    }
    expect(email.text).toContain('January 15, 2027 at 12:00 PM UTC');
    expect(email.text).toContain('Its timing or status may change.');
    expect(email.text).toContain('documents and their current status');
    expect(email.html).toContain('src="https://salesmora.ai/branding/salesmora-email-logo.png"');
  });

  it('includes only changed documents and describes urgent changes', () => {
    const email = renderLegalChangeEmail({ ...notice, privacyDocumentId: undefined, mode: 'urgent' }, 'http://localhost:3000');
    expect(email.text).toContain('urgent legal or security update');
    expect(email.text).not.toContain('Updated Privacy Policy');
  });

  it('rejects invalid identifiers, empty changes, and unsafe origins', () => {
    expect(() => renderLegalChangeEmail({ ...notice, changeId: 'invalid' }, 'https://salesmora.ai')).toThrow();
    expect(() => renderLegalChangeEmail({ ...notice, termsDocumentId: undefined, privacyDocumentId: undefined }, 'https://salesmora.ai')).toThrow();
    for (const origin of ['http://example.test', 'https://user:password@example.test', 'javascript:alert(1)']) {
      expect(() => renderLegalChangeEmail(notice, origin)).toThrow();
    }
  });
});
