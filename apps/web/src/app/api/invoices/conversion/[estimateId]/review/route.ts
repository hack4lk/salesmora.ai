import { NextResponse } from "next/server";
import { invoiceConversionReviewQuerySchema, invoiceConversionReviewSchema } from "@salesmora/contracts";
import { readInvoiceConversionReview } from "@salesmora/data";
import { enabledPermissions } from "../../../../../../server/authorization/permissions";
import { invoiceHeaders, invoiceRequest } from "../../../../../../server/invoices/http";
import { database } from "../../../../../../server/workspaces/store";

type RouteContext = { params: Promise<{ estimateId: string }> };

export function GET(request: Request, { params }: RouteContext) {
  return invoiceRequest(request, async identity => {
    const { estimateId } = await params;
    const input = invoiceConversionReviewQuerySchema.safeParse({ workspaceId: identity.workspaceId, estimateId });
    if (!input.success) {
      return NextResponse.json({ error: "This estimate is unavailable." }, { status: 404, headers: invoiceHeaders });
    }
    const review = await readInvoiceConversionReview(database(), identity, enabledPermissions, input.data, { includeExistingInvoice: true });
    return NextResponse.json(invoiceConversionReviewSchema.parse(review),
      { headers: invoiceHeaders });
  });
}
