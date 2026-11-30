import { renderInvoicePage } from "../../../../../server/invoices/page";

export const dynamic = "force-dynamic";
export const metadata = { title: "Invoice preview" };

export default async function InvoicePreviewPage({ params, searchParams }: {
  params: Promise<{ invoiceId: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const [{ invoiceId }, query] = await Promise.all([params, searchParams]);
  return renderInvoicePage("preview", query, invoiceId);
}
