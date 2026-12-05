import { describe, expect, it } from 'vitest';
import type { InvoiceIssuedSnapshot } from '@salesmora/contracts';
import { quickBooksInvoiceCsv } from './quickbooks-csv';

function invoice(recipientName = 'River, "North"') {
  const content: InvoiceIssuedSnapshot['content'] = {
    number: 'INV-0042', name: 'Maintenance', issueDate: '2026-11-30', dueDate: '2026-12-08', recipientName,
    recipientEmail: 'fixture@example.test', serviceAddress: '', preparedBy: '', scope: '', message: '',
    paymentTerms: '', termsNote: '', discount: { type: 'none' }, taxRate: '0',
    business: { name: 'Fixture', address: '', phone: '', email: '', licenseLine: '', logoPath: null, requireServiceAddress: false },
    items: [],
  };
  return { formatVersion: 1 as const, content, amounts: {
    lineAmountsCents: [12345, 505, 0], subtotalCents: 12850, discountCents: 0, taxCents: 0, totalCents: 12850,
  } };
}

describe('QuickBooks Online invoice CSV', () => {
  it('uses the supported columns, quotes names, preserves line totals and omits zero-charge items', () => {
    expect(quickBooksInvoiceCsv(invoice())).toBe(
      '"*InvoiceNo","*Customer","*InvoiceDate","*DueDate","*ItemAmount","Taxable"\r\n' +
      '"INV-0042","River, ""North""","11/30/2026","12/08/2026","123.45","N"\r\n' +
      '"INV-0042","River, ""North""","11/30/2026","12/08/2026","5.05","N"\r\n',
    );
  });

  it.each(['taxCents', 'discountCents'] as const)('rejects unsupported %s', field => {
    const snapshot = invoice();
    snapshot.amounts[field] = 1;
    expect(() => quickBooksInvoiceCsv(snapshot)).toThrow('without sales tax or discounts');
  });

  it('rejects a formula-prefixed customer instead of changing the QuickBooks match', () => {
    expect(() => quickBooksInvoiceCsv(invoice(' =A1'))).toThrow('customer name cannot be exported safely');
  });

  it('rejects a configured tax rate even if the tax rounds to zero', () => {
    const snapshot = invoice();
    snapshot.content.taxRate = '0.001';
    expect(() => quickBooksInvoiceCsv(snapshot)).toThrow('without sales tax or discounts');
  });

  it('rejects line amounts that do not match the issued total', () => {
    const snapshot = invoice();
    snapshot.amounts.totalCents--;
    expect(() => quickBooksInvoiceCsv(snapshot)).toThrow('line amounts cannot be represented');
  });
});
