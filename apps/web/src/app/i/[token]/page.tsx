import type { Metadata } from "next";
import { PublicInvoicePage } from "../../../features/invoices/public-invoice-page/public-invoice-page";

export const dynamic = "force-dynamic";
export const metadata: Metadata = {
  title: "Invoice",
  robots: { index: false, follow: false, noarchive: true },
  referrer: "no-referrer",
};

export default async function InvoicePage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  return <PublicInvoicePage token={token} />;
}
