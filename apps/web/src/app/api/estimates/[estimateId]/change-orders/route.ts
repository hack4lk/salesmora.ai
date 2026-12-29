import { createEstimateChangeOrderDraftSchema, estimateIdSchema } from "@salesmora/contracts";
import { createEstimateChangeOrderDraft, readEstimateChangeOrderList } from "@salesmora/data";
import { enabledPermissions } from "../../../../../server/authorization/permissions";
import { changeOrderRequest, changeOrderResponse } from "../../../../../server/estimates/change-orders";
import { database } from "../../../../../server/workspaces/store";

type Route = { params: Promise<{ estimateId: string }> };

export function GET(request: Request, { params }: Route) {
  return changeOrderRequest(request, async identity => {
    const { estimateId } = await params;
    if (!estimateIdSchema.safeParse(estimateId).success) return changeOrderResponse({ error: "This estimate is unavailable." }, 404);
    return changeOrderResponse(await readEstimateChangeOrderList(database(), identity, enabledPermissions, estimateId));
  });
}

export function POST(request: Request, { params }: Route) {
  return changeOrderRequest(request, async (identity, body) => {
    const { estimateId } = await params;
    if (!estimateIdSchema.safeParse(estimateId).success) return changeOrderResponse({ error: "This estimate is unavailable." }, 404);
    const input = createEstimateChangeOrderDraftSchema.parse(body);
    if (input.estimateId !== estimateId) return changeOrderResponse({ error: "The estimate identifier does not match the request." }, 400);
    return changeOrderResponse(await createEstimateChangeOrderDraft(database(), identity, enabledPermissions, input), 201);
  }, true);
}
