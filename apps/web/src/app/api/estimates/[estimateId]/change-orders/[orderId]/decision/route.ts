import {
  estimateChangeOrderDecisionHistorySchema, estimateChangeOrderDecisionReceiptSchema,
  estimateIdSchema, recordEstimateChangeOrderDecisionSchema,
} from "@salesmora/contracts";
import { readEstimateChangeOrderDecisionHistory, recordEstimateChangeOrderDecision } from "@salesmora/data";
import { enabledPermissions } from "../../../../../../../server/authorization/permissions";
import { changeOrderRequest, changeOrderResponse } from "../../../../../../../server/estimates/change-orders";
import { database } from "../../../../../../../server/workspaces/store";

type Route = { params: Promise<{ estimateId: string; orderId: string }> };

export function GET(request: Request, { params }: Route) {
  return changeOrderRequest(request, async identity => {
    const { estimateId, orderId } = await params;
    if (![estimateId, orderId].every(id => estimateIdSchema.safeParse(id).success)) {
      return changeOrderResponse({ error: "This change order is unavailable." }, 404);
    }
    const cursor = new URL(request.url).searchParams.get("beforeVersion");
    const history = await readEstimateChangeOrderDecisionHistory(
      database(), identity, enabledPermissions, estimateId, orderId, cursor === null ? undefined : Number(cursor),
    );
    return changeOrderResponse(estimateChangeOrderDecisionHistorySchema.parse(history));
  });
}

export function POST(request: Request, { params }: Route) {
  return changeOrderRequest(request, async (identity, body) => {
    const { estimateId, orderId } = await params;
    if (![estimateId, orderId].every(id => estimateIdSchema.safeParse(id).success)) {
      return changeOrderResponse({ error: "This change order is unavailable." }, 404);
    }
    const input = recordEstimateChangeOrderDecisionSchema.parse(body);
    if (input.estimateId !== estimateId || input.orderId !== orderId) {
      return changeOrderResponse({ error: "The change order identifier does not match the request." }, 400);
    }
    const result = await recordEstimateChangeOrderDecision(database(), identity, enabledPermissions, input);
    return changeOrderResponse(estimateChangeOrderDecisionReceiptSchema.parse(result));
  }, true);
}
