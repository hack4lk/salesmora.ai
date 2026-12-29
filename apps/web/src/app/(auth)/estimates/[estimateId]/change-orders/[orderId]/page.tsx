import { renderEstimateChangeOrderPage, type EstimateEditorSearchParams } from "../../../../../../server/estimates/editor-page";

export const dynamic = "force-dynamic";
export const metadata = { title: "Change order" };

export default async function EstimateChangeOrderPage({ params, searchParams }: {
  params: Promise<{ estimateId: string; orderId: string }>;
  searchParams: Promise<EstimateEditorSearchParams>;
}) {
  const [{ estimateId, orderId }, query] = await Promise.all([params, searchParams]);
  return renderEstimateChangeOrderPage(estimateId, orderId, query);
}
