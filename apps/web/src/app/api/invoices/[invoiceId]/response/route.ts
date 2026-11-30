import { NextResponse } from "next/server";
import { invoiceIssuanceReviewQuerySchema, invoiceStaffDecisionRequestSchema, invoiceStaffDecisionReviewSchema } from "@salesmora/contracts";
import { readInvoiceCustomerDecision, recordInvoiceCustomerDecision } from "@salesmora/data";
import { enabledPermissions } from "../../../../../server/authorization/permissions";
import { bindInvoiceActorBody, bindInvoiceBody, invoiceHeaders, invoiceRequest } from "../../../../../server/invoices/http";
import { database } from "../../../../../server/workspaces/store";

type Context = { params: Promise<{ invoiceId: string }> };

export function GET(request: Request, { params }: Context) {
  return invoiceRequest(request, async identity => {
    const { invoiceId } = await params;
    const input = invoiceIssuanceReviewQuerySchema.safeParse({ workspaceId: identity.workspaceId, invoiceId });
    if (!input.success) return NextResponse.json({ error: "This invoice is unavailable." }, { status: 404, headers: invoiceHeaders });
    return NextResponse.json(invoiceStaffDecisionReviewSchema.parse(
      await readInvoiceCustomerDecision(database(), identity, enabledPermissions, input.data),
    ), { headers: invoiceHeaders });
  });
}

export function POST(request: Request, { params }: Context) {
  return invoiceRequest(request, async (identity, body) => {
    const { invoiceId } = await params;
    const bound = bindInvoiceBody(bindInvoiceActorBody(body, identity), identity.workspaceId, invoiceId);
    const input = invoiceStaffDecisionRequestSchema.safeParse(bound);
    if (!input.success) return NextResponse.json({
      error: "Review the invoice response and try again.", code: "validation",
    }, { status: 422, headers: invoiceHeaders });
    return NextResponse.json(invoiceStaffDecisionReviewSchema.parse(
      await recordInvoiceCustomerDecision(database(), identity, enabledPermissions, input.data),
    ), { headers: invoiceHeaders });
  }, true);
}
