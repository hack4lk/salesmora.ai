import { estimateIdSchema, shareEstimateChangeOrderSchema, updateEstimateChangeOrderDraftSchema } from "@salesmora/contracts";
import { shareEstimateChangeOrder, updateEstimateChangeOrderDraft } from "@salesmora/data";
import { enabledPermissions } from "../../../../../../server/authorization/permissions";
import { changeOrderRequest, changeOrderResponse, loadChangeOrderEditor } from "../../../../../../server/estimates/change-orders";
import { database } from "../../../../../../server/workspaces/store";
import { configuredEstimateEmailDeliveryAvailable, configuredEstimateSharingAvailable } from "../../../../../../server/estimates/sharing-availability";

type Route = { params: Promise<{ estimateId: string; orderId: string }> };

export function GET(request: Request, { params }: Route) {
  return changeOrderRequest(request, async identity => {
    const { estimateId, orderId } = await params;
    if (![estimateId, orderId].every(id => estimateIdSchema.safeParse(id).success)) {
      return changeOrderResponse({ error: "This change order is unavailable." }, 404);
    }
    return changeOrderResponse(await loadChangeOrderEditor(identity, estimateId, orderId));
  });
}

export function PUT(request: Request, { params }: Route) {
  return changeOrderRequest(request, async (identity, body) => {
    const { estimateId, orderId } = await params;
    if (![estimateId, orderId].every(id => estimateIdSchema.safeParse(id).success)) {
      return changeOrderResponse({ error: "This change order is unavailable." }, 404);
    }
    const input = updateEstimateChangeOrderDraftSchema.parse(body);
    if (input.estimateId !== estimateId || input.orderId !== orderId) {
      return changeOrderResponse({ error: "The change order identifier does not match the request." }, 400);
    }
    return changeOrderResponse(await updateEstimateChangeOrderDraft(database(), identity, enabledPermissions, input));
  }, true);
}

export function POST(request: Request, { params }: Route) {
  return changeOrderRequest(request, async (identity, body) => {
    const { estimateId, orderId } = await params;
    if (![estimateId, orderId].every(id => estimateIdSchema.safeParse(id).success)) {
      return changeOrderResponse({ error: "This change order is unavailable." }, 404);
    }
    const input = shareEstimateChangeOrderSchema.parse(body);
    if (input.estimateId !== estimateId || input.orderId !== orderId) {
      return changeOrderResponse({ error: "The change order identifier does not match the request." }, 400);
    }
    if (!configuredEstimateSharingAvailable()) return changeOrderResponse({ error: "Publishing is unavailable." }, 503);
    if (input.mode === "send" && !configuredEstimateEmailDeliveryAvailable()) {
      return changeOrderResponse({ error: "Email delivery is unavailable. You can publish without email." }, 503);
    }
    return changeOrderResponse(await shareEstimateChangeOrder(database(), identity, enabledPermissions, input));
  }, true);
}
