import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it } from 'vitest';
import { RegistrationForm, type RegistrationFormProps } from './registration-form';

const props: RegistrationFormProps = {
  termsHref: '/terms', privacyHref: '/privacy', onSubmit: async () => ({ ok: true }),
};

it('shows only supplied upcoming documents while retaining current agreement links', () => {
  const markup = renderToStaticMarkup(createElement(RegistrationForm, {
    ...props, upcomingDocuments: { effectiveDate: 'January 15, 2027', termsHref: '/legal-documents/upcoming' },
  }));
  expect(markup).toContain('January 15, 2027');
  expect(markup).toContain('href="/legal-documents/upcoming"');
  expect(markup).toContain('Preview upcoming Terms');
  expect(markup).not.toContain('Preview upcoming Privacy Policy');
  expect(markup).toContain('href="/terms"');
  expect(markup).toContain('href="/privacy"');
});

it('omits the upcoming notice when there are no scheduled documents', () => {
  expect(renderToStaticMarkup(createElement(RegistrationForm, props))).not.toContain('Upcoming document changes');
});
