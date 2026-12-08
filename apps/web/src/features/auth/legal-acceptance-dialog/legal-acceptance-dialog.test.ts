import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it } from 'vitest';
import { LegalAcceptanceDialog } from './legal-acceptance-dialog';

it('shows the specific document versions and only supplied account-management links', () => {
  const markup = renderToStaticMarkup(createElement(LegalAcceptanceDialog, {
    terms: { id: 'terms-1', version: 'one', href: '/legal/terms/one' },
    privacy: { id: 'privacy-2', version: 'two', href: '/legal/privacy/two' },
    deletionHref: '/settings/account', supportHref: 'mailto:help@example.test',
    onAccept: async () => ({ ok: true }), onSignOut: async () => {},
  }));
  expect(markup).toContain('Version one');
  expect(markup).toContain('Version two');
  expect(markup).toContain('href="/legal/terms/one"');
  expect(markup).toContain('href="/legal/privacy/two"');
  expect(markup).toContain('Delete account');
  expect(markup).not.toContain('Cancel subscription');
  expect(markup).not.toContain('Export data');
});

it('offers a support deletion request when supplied instead of self-service deletion', () => {
  const markup = renderToStaticMarkup(createElement(LegalAcceptanceDialog, {
    terms: { id: 'terms-1', version: 'one', href: '/legal/terms/one' },
    privacy: { id: 'privacy-2', version: 'two', href: '/legal/privacy/two' },
    deletionSupportHref: 'mailto:help@example.test?subject=Account%20deletion',
    supportHref: 'mailto:help@example.test',
    onAccept: async () => ({ ok: true }), onSignOut: async () => {},
  }));
  expect(markup).toContain('href="mailto:help@example.test?subject=Account%20deletion"');
  expect(markup).toContain('Request account deletion');
  expect(markup).not.toContain('>Delete account</a>');
});
