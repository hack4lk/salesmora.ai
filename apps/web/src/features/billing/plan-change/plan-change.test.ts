import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it } from 'vitest';
import { PlanChange, type PlanChangeProps } from './plan-change';

it('labels a new subscription quote as before tax rather than the amount due', () => {
  const props: PlanChangeProps = {
    currentPlan: 'free',
    quote: { id: 'a0000000-0000-4000-8000-000000000001', plan: 'starter', kind: 'checkout', amountDue: 499, currency: 'usd', effectiveAt: '2026-10-13T00:00:00.000Z', expiresAt: '2099-01-01T00:00:00.000Z' },
    onPreview: () => {}, onConfirm: () => {}, onRefresh: () => {}, onClose: () => {}, onBack: () => {},
  };
  const markup = renderToStaticMarkup(createElement(PlanChange, props));
  expect(markup).toContain('Monthly price before tax');
  expect(markup).toContain('Applicable tax and the total are calculated in Checkout.');
  expect(markup).not.toContain('Due today');
});

it('requires acknowledgment before scheduling a downgrade', () => {
  const markup = renderToStaticMarkup(createElement(PlanChange, {
    currentPlan: 'premium',
    quote: { id: 'a0000000-0000-4000-8000-000000000001', plan: 'standard', kind: 'downgrade', amountDue: 0, currency: 'usd', effectiveAt: '2098-10-13T00:00:00.000Z', expiresAt: '2098-01-01T00:00:00.000Z' },
    onPreview: () => {}, onConfirm: () => {}, onRefresh: () => {}, onClose: () => {}, onBack: () => {},
  }));
  expect(markup).toMatch(/<input[^>]+type="checkbox"[^>]+required/);
  expect(markup).toContain('all workspace AI apps will disconnect');
  expect(markup).toContain('up to 15 minutes');
  expect(markup).toMatch(/<button[^>]+disabled[^>]*>Schedule downgrade/);
});
