export const invoiceQuickBooksExportData = {
  heading: 'QuickBooks Online',
  export: 'Export to QuickBooks',
  reviewTitle: 'Export this invoice to QuickBooks?',
  instructions: 'In QuickBooks Online, go to Settings → Import data → Invoices. Upload the CSV and select *Customer if the Customer mapping is blank. Review the remaining mappings, choose M/D/YYYY, and verify the customer and invoice total before importing.',
  repeat: 'A CSV was already generated for this invoice. Before importing again, check QuickBooks for a matching customer, invoice date, and total. QuickBooks may assign a different invoice number.',
  download: 'Download CSV',
  generated: 'QuickBooks CSV generated.',
  unavailable: 'QuickBooks CSV export is unavailable for this invoice.',
  changed: 'The invoice or export history changed. Open the export review again.',
  stories: {
    workspaceId: '00000000-0000-4000-8000-000000000001',
    invoiceId: '00000000-0000-4000-8000-000000000002',
    invoiceNumber: 'INV-0042',
    blocked: 'QuickBooks CSV export requires an invoice without sales tax or discounts.',
  },
} as const;
