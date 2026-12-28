import { NextResponse } from "next/server";
import {
  confirmInvoiceChangeOrderCoverageSchema, invoiceChangeOrderBillingReviewSchema,
  invoiceChangeOrderConfirmationSchema, invoiceChangeOrderCoverageQuerySchema,
} from "@salesmora/contracts";
import { confirmInvoiceChangeOrderCoverage, readInvoiceChangeOrderBillingReview } from "@salesmora/data";
import { enabledPermissions } from "../../../../../server/authorization/permissions";
import { bindInvoiceActorBody, bindInvoiceBody, invoiceHeaders, invoiceRequest } from "../../../../../server/invoices/http";
import { database } from "../../../../../server/workspaces/store";

type Route = { params: Promise<{ invoiceId: string }> };

export function GET(request: Request, { params }: Route) {
  return invoiceRequest(request, async identity => {
    const input = invoiceChangeOrderCoverageQuerySchema.safeParse({ workspaceId: identity.workspaceId, ...await params });
    if (!input.success) return NextResponse.json({ error: "This invoice is unavailable." }, { status: 404, headers: invoiceHeaders });
    const result = await readInvoiceChangeOrderBillingReview(database(), identity, enabledPermissions, input.data);
    return NextResponse.json(invoiceChangeOrderBillingReviewSchema.nullable().parse(result), { headers: invoiceHeaders });
  });
}

export function POST(request: Request, { params }: Route) {
  return invoiceRequest(request, async (identity, body) => {
    const { invoiceId } = await params;
    const input = confirmInvoiceChangeOrderCoverageSchema.safeParse(bindInvoiceBody(bindInvoiceActorBody(body, identity), identity.workspaceId, invoiceId));
    if (!input.success) return NextResponse.json({ error: "Check the change order coverage and try again." }, { status: 422, headers: invoiceHeaders });
    const result = await confirmInvoiceChangeOrderCoverage(database(), identity, enabledPermissions, input.data);
    return NextResponse.json(invoiceChangeOrderConfirmationSchema.parse(result), { headers: invoiceHeaders });
  }, true);
}
