import { renderToStaticMarkup } from 'react-dom/server';
import { createElement } from 'react';
import { describe, expect, it } from 'vitest';
import { PrivacyDocument } from '../privacy-document/privacy-document';
import { TermsDocument } from '../terms-document/terms-document';

describe('legal documents', () => {
  it('renders the first Terms of Service with its effective date', () => {
    const html = renderToStaticMarkup(createElement(TermsDocument));
    expect(html).toContain('Effective date: December 8, 2026');
    expect(html).toContain('at least 18 years old');
    expect(html).toContain('fees paid for SalesMora during the 12 months');
    expect(html).toContain('at least 30 days before they take effect');
    expect(html).toContain('mailto:info@karpukcreative.com');
  });
  it('renders privacy decisions with the same effective date', () => {
    const html = renderToStaticMarkup(createElement(PrivacyDocument));
    expect(html).toContain('Effective date: December 8, 2026');
    expect(html).toContain('account-level usage information to market SalesMora');
    expect(html).toContain('OpenAI is an AI service provider');
    expect(html).toContain('eligible for deletion after 90 days of inactivity');
    expect(html).toContain('mailto:info@karpukcreative.com');
  });
});
