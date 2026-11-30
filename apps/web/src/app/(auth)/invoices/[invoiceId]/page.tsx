import { renderInvoicePage } from "../../../../server/invoices/page";

export const dynamic = "force-dynamic";
export const metadata = { title: "Invoice Draft" };

export default async function Page({ params, searchParams }: {
  params: Promise<{ invoiceId: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  return renderInvoicePage("detail", await searchParams, (await params).invoiceId);
}
