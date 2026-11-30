import { renderInvoicePage } from "../../../../../server/invoices/page";

export const dynamic = "force-dynamic";
export const metadata = { title: "Record invoice payment" };

export default async function Page({ params, searchParams }: {
  params: Promise<{ invoiceId: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  return renderInvoicePage("payment", await searchParams, (await params).invoiceId);
}
