import "server-only";
import { NextResponse } from "next/server";
import { EstimateContractError, estimateChangeOrderEditorReadSchema } from "@salesmora/contracts";
import { EstimateChangeOrderConflictError, EstimateChangeOrderValidationError, readEstimateChangeOrderReview } from "@salesmora/data";
import { estimateHeaders, estimateRequest, type EstimateRequestIdentity } from "./http";
import { enabledPermissions } from "../authorization/permissions";
import { database } from "../workspaces/store";
import { configuredEstimateEmailDeliveryAvailable, configuredEstimateSharingAvailable } from "./sharing-availability";

export async function loadChangeOrderEditor(identity: EstimateRequestIdentity, estimateId: string, orderId: string) {
  const result = await readEstimateChangeOrderReview(database(), identity, enabledPermissions, estimateId, orderId);
  const base = { id: result.id, number: result.number, version: result.version, status: result.status, document: result.document };
  return estimateChangeOrderEditorReadSchema.parse(result.state === "shared" ? { ...base, state: result.state, delivery: result.delivery,
    linkAvailable: configuredEstimateSharingAvailable() && result.linkAvailable, decisionReview: result.decisionReview,
  } : {
    ...base, state: result.state, editor: result.editor, canEdit: result.canEdit, draft: result.draft, sharingIssue: result.sharingIssue,
    canShare: configuredEstimateSharingAvailable() && result.canShare, reviewHash: result.reviewHash,
    canEmail: result.canShare && configuredEstimateEmailDeliveryAvailable(), recipientEmail: result.recipientEmail,
  });
}

export function changeOrderResponse(data: unknown, status = 200) {
  return NextResponse.json(data, { status, headers: estimateHeaders });
}

export function changeOrderRequest(
  request: Request, run: (identity: EstimateRequestIdentity, body: unknown) => Promise<Response>, write = false,
) {
  return estimateRequest(request, async (identity, body) => {
    try {
      return await run(identity, body);
    } catch (error) {
      if (error instanceof EstimateChangeOrderConflictError) return changeOrderResponse({ error: error.message, code: "conflict" }, 409);
      if (error instanceof EstimateChangeOrderValidationError) return changeOrderResponse({ error: error.message }, 422);
      if (error instanceof EstimateContractError) return changeOrderResponse({ error: "Check the change order details and try again." }, 422);
      throw error;
    }
  }, write);
}
