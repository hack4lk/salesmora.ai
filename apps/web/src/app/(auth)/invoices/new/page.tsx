import { renderInvoicePage } from "../../../../server/invoices/page";

export const dynamic = "force-dynamic";
export const metadata = { title: "New invoice Draft" };

export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  return renderInvoicePage("new", await searchParams);
}
