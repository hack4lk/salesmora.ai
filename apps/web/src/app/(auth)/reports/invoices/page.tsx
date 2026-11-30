import { renderInvoiceReportsPage } from "../../../../server/reports/read-page";

export const dynamic = "force-dynamic";
export const metadata = { title: "Invoice reporting | SalesMora" };
export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  return renderInvoiceReportsPage(await searchParams);
}
