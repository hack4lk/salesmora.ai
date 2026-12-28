import type { Metadata } from "next";
import { loadPublicChangeOrder } from "../../../../server/estimates/public-change-order";
import { PublicEstimateChangeOrder } from "../../../../features/estimates/estimate-change-order-sharing/public-estimate-change-order";
import { changeOrderPaperDocument } from "../../../../features/estimates/estimate-change-order-draft/change-order-editor-data";

export const dynamic = "force-dynamic";
export const metadata: Metadata = {
  title: "Change order", robots: { index: false, follow: false, noarchive: true }, referrer: "no-referrer",
};

export default async function PublicChangeOrderPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const order = await loadPublicChangeOrder(token);
  const source = order.state === "ready" ? { state: "ready" as const, document: changeOrderPaperDocument(order.document) }
    : { state: order.state === "expired" || order.state === "withdrawn" ? order.state : "unavailable" as const };
  return <main className="mx-auto w-full max-w-5xl px-4 py-8 print:p-0"><PublicEstimateChangeOrder source={source} /></main>;
}
