import { NextResponse } from "next/server";
import { invoiceIssuanceResolutionSchema, issueInvoiceSchema } from "@salesmora/contracts";
import { resolveInvoiceIssuance } from "@salesmora/data";
import { enabledPermissions } from "../../../../../server/authorization/permissions";
import { bindInvoiceActorBody, bindInvoiceBody, invoiceHeaders, invoiceRequest } from "../../../../../server/invoices/http";
import { database } from "../../../../../server/workspaces/store";

type RouteContext = { params: Promise<{ invoiceId: string }> };

export function POST(request: Request, { params }: RouteContext) {
  return invoiceRequest(request, async (identity, body) => {
    const { invoiceId } = await params;
    if (!issueInvoiceSchema.shape.invoiceId.safeParse(invoiceId).success) {
      return NextResponse.json({ error: "This invoice is unavailable." }, { status: 404, headers: invoiceHeaders });
    }
    const input = issueInvoiceSchema.safeParse(bindInvoiceBody(bindInvoiceActorBody(body, identity), identity.workspaceId, invoiceId));
    if (!input.success) return NextResponse.json({ error: "Check the invoice submission and try again.", code: "validation" }, { status: 422, headers: invoiceHeaders });
    const result = await resolveInvoiceIssuance(database(), identity, enabledPermissions, input.data);
    return NextResponse.json(invoiceIssuanceResolutionSchema.parse(result), { headers: invoiceHeaders });
  }, true);
}
