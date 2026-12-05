import type { InvoiceIssuedSnapshot } from '@salesmora/contracts';
import { csvLine } from '../leads/csv';
import { InvoiceDraftValidationError } from './drafts';

// Match the QuickBooks Online invoice template, including its line-level tax indicator.
const headers = ['*InvoiceNo', '*Customer', '*InvoiceDate', '*DueDate', '*ItemAmount', 'Taxable'];
const date = (iso: string) => `${iso.slice(5, 7)}/${iso.slice(8, 10)}/${iso.slice(0, 4)}`;

export function quickBooksInvoiceCsv({ content, amounts }: InvoiceIssuedSnapshot) {
  if (Number(content.taxRate) > 0 || amounts.taxCents || amounts.discountCents) {
    throw new InvoiceDraftValidationError('QuickBooks CSV export requires an invoice without sales tax or discounts.');
  }
  if (amounts.totalCents <= 0) {
    throw new InvoiceDraftValidationError('QuickBooks CSV export requires an invoice with a positive balance.');
  }
  // Spreadsheet formula neutralization must not silently change the customer used for import matching.
  if (/^[\s\uFEFF]*[=+\-@]/u.test(content.recipientName) || /^[\t\r\n]/u.test(content.recipientName)) {
    throw new InvoiceDraftValidationError('The customer name cannot be exported safely as CSV. Enter this invoice in QuickBooks manually.');
  }
  const lines = amounts.lineAmountsCents.filter(cents => cents > 0);
  if (!lines.length || lines.length > 1_000 || lines.reduce((sum, cents) => sum + cents, 0) !== amounts.totalCents) {
    throw new InvoiceDraftValidationError('These invoice line amounts cannot be represented in the QuickBooks CSV.');
  }
  const columns = [content.number, content.recipientName, date(content.issueDate), date(content.dueDate)];
  return csvLine(headers) + lines.map(cents => csvLine([...columns, (cents / 100).toFixed(2), 'N'])).join('');
}
