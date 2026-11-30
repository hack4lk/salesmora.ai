import { NextResponse } from "next/server";
import { invoiceIssuanceReviewQuerySchema, invoiceStaffIssuanceReviewSchema } from "@salesmora/contracts";
import { readInvoiceIssuanceReview } from "@salesmora/data";
import { enabledPermissions } from "../../../../../server/authorization/permissions";
import { invoiceHeaders, invoiceRequest } from "../../../../../server/invoices/http";
import { database } from "../../../../../server/workspaces/store";

type RouteContext = { params: Promise<{ invoiceId: string }> };

export function GET(request: Request, { params }: RouteContext) {
  return invoiceRequest(request, async identity => {
    const { invoiceId } = await params;
    const input = invoiceIssuanceReviewQuerySchema.safeParse({ workspaceId: identity.workspaceId, invoiceId });
    if (!input.success) return NextResponse.json({ error: "This invoice is unavailable." }, { status: 404, headers: invoiceHeaders });
    const result = await readInvoiceIssuanceReview(database(), identity, enabledPermissions, input.data);
    return NextResponse.json(invoiceStaffIssuanceReviewSchema.parse(result), { headers: invoiceHeaders });
  });
}
