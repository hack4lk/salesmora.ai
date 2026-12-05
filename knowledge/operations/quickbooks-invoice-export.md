# Export an invoice to QuickBooks Online

## Enable QuickBooks Online

Open **Integrations**, select **QuickBooks Online**, and confirm your U.S. QuickBooks company supports invoice imports and has no sales tax configured. A workspace member with integration management access can enable export. The workspace needs Standard or Premium and access to the QuickBooks rollout. If the card shows **Coming soon**, export is unavailable in that workspace.

## Download and import an invoice

Open an issued unpaid invoice, select **Export to QuickBooks**, and review the download. Export requires invoice read and export permission. In QuickBooks Online, open **Settings → Import data → Invoices**, select **Upload a file to import data**, and upload your CSV. Review the mappings below and choose **M/D/YYYY** for the dates. Verify the customer, invoice number, and total before importing.

| QuickBooks field | Current CSV heading | Earlier CSV heading |
| --- | --- | --- |
| Invoice No | `*InvoiceNo` | `Invoice number` |
| Customer | `*Customer` | `Customer` |
| Invoice Date | `*InvoiceDate` | `Invoice date` |
| Due Date | `*DueDate` | `Due date` |
| Item Amount | `*ItemAmount` | `Item amount` |
| Taxable | `Taxable` | Download a fresh CSV if QuickBooks asks for this column |

If the Customer mapping is blank, select `*Customer` manually. QuickBooks matches customers by display name. If the customer is new, use **Add new customers** on the upload step. SalesMora marks every exported line `N` in the Taxable column for this no-sales-tax workflow.

To keep SalesMora invoice numbers, turn on **Custom transaction numbers** in QuickBooks under **Settings → Account and settings → Sales → Sales form content** before importing. Otherwise, QuickBooks can assign its own number. Review the products or services assigned to the imported lines, since SalesMora sends line amounts without product or service names. [Intuit’s invoice import guide](https://quickbooks.intuit.com/learn-support/s/ooxbu36397/attachments/ooxbu36397/reports-and-accounting/74048/1/invoice_import_guide.pdf)

## Check a warning or error

SalesMora flags invoices that are void, paid, or contain a sales tax rate, a tax amount, or a discount, since the supported CSV flow cannot represent them as issued. Intuit limits this import method to supported company configurations. If SalesMora warns that a CSV was already generated, check for a matching customer, invoice date, and total in QuickBooks before importing again. SalesMora records CSV generation. Import status is available in QuickBooks after you finish the import.
