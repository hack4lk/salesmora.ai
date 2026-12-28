import { estimateIdSchema } from "@salesmora/contracts";
import { readEstimateChangeOrderCustomerLink } from "@salesmora/data";
import { enabledPermissions } from "../../../../../../../server/authorization/permissions";
import { changeOrderRequest, changeOrderResponse } from "../../../../../../../server/estimates/change-orders";
import { configuredEstimateSharingAvailable } from "../../../../../../../server/estimates/sharing-availability";
import { database } from "../../../../../../../server/workspaces/store";

export function GET(request: Request, { params }: { params: Promise<{ estimateId: string; orderId: string }> }) {
  return changeOrderRequest(request, async identity => {
    const { estimateId, orderId } = await params;
    if (!configuredEstimateSharingAvailable() || ![estimateId, orderId].every(id => estimateIdSchema.safeParse(id).success)) {
      return changeOrderResponse({ error: "This customer link is unavailable." }, 404);
    }
    const { token } = await readEstimateChangeOrderCustomerLink(database(), identity, enabledPermissions, estimateId, orderId);
    return changeOrderResponse({ path: `/e/change-order/${token}` });
  });
}
