import { describe, expect, it } from 'vitest';
import { legalDocumentSnapshotSchema } from './legal-evidence';

const snapshot = {
  title: 'Terms',
  contentsLabel: 'Contents',
  documentLabel: 'Terms',
  metadata: 'Version 1',
  notice: null,
  sections: [{
    id: 'contact',
    title: 'Contact',
    paragraphs: [[{ text: 'Contact ' }, { text: 'support', href: 'mailto:help@example.test', strong: true }]],
  }],
};

describe('legal document snapshots', () => {
  it('preserves ordered text, emphasis and links without HTML', () => {
    expect(legalDocumentSnapshotSchema.parse(snapshot)).toEqual(snapshot);
  });
  it('rejects unsafe links, duplicate sections and unsupported markup', () => {
    for (const href of ['javascript:alert(1)', '//evil.example', '/\\evil.example', 'https://user:pass@example.test']) {
      expect(legalDocumentSnapshotSchema.safeParse({
        ...snapshot, sections: [{ ...snapshot.sections[0], paragraphs: [[{ text: 'link', href }]] }],
      }).success).toBe(false);
    }
    expect(legalDocumentSnapshotSchema.safeParse({ ...snapshot, sections: [snapshot.sections[0], snapshot.sections[0]] }).success).toBe(false);
    expect(legalDocumentSnapshotSchema.safeParse({ ...snapshot, html: '<script>bad</script>' }).success).toBe(false);
  });
});
