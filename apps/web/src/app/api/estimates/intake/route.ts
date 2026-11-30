import { NextResponse } from "next/server";
import { estimateIntakeQuerySchema } from "@salesmora/contracts";
import { readEstimateIntake } from "@salesmora/data";
import { database } from "../../../../server/workspaces/store";
import { enabledPermissions } from "../../../../server/authorization/permissions";
import { estimateHeaders, estimateRequest } from "../../../../server/estimates/http";

export function GET(request: Request) {
  return estimateRequest(request, async identity => {
    const params = new URL(request.url).searchParams;
    const parsed = estimateIntakeQuerySchema.safeParse({
      workspaceId: identity.workspaceId,
      kind: params.get("kind"),
      q: params.get("q") ?? "",
      ...(params.has("customerId") ? { customerId: params.get("customerId") } : {}),
    });
    if (!parsed.success) return NextResponse.json({ error: "Check the search details and try again." }, { status: 422, headers: estimateHeaders });
    const result = await readEstimateIntake(database(), identity, enabledPermissions, parsed.data);
    return NextResponse.json(result, { headers: estimateHeaders });
  });
}
