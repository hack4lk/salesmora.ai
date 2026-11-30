import { NextResponse } from "next/server";
import { resolveInvoiceDraftCreationSchema } from "@salesmora/contracts";
import { resolveInvoiceDraftCreation } from "@salesmora/data";
import { enabledPermissions } from "../../../../../../server/authorization/permissions";
import { bindInvoiceActorBody, invoiceHeaders, invoiceRequest } from "../../../../../../server/invoices/http";
import { database } from "../../../../../../server/workspaces/store";

type RouteContext = { params: Promise<{ submissionId: string }> };

export function POST(request: Request, { params }: RouteContext) {
  return invoiceRequest(request, async (identity, body) => {
    const { submissionId } = await params;
    if (!resolveInvoiceDraftCreationSchema.shape.submissionId.safeParse(submissionId).success) {
      return NextResponse.json({ error: "This invoice submission is unavailable." }, { status: 404, headers: invoiceHeaders });
    }
    const input = resolveInvoiceDraftCreationSchema.safeParse(bindInvoiceActorBody(body, identity));
    if (!input.success || input.data.submissionId !== submissionId) {
      return NextResponse.json({ error: "Check the invoice submission and try again.", code: "validation" }, { status: 422, headers: invoiceHeaders });
    }
    const result = await resolveInvoiceDraftCreation(database(), identity, enabledPermissions, input.data);
    return NextResponse.json(result, { headers: invoiceHeaders });
  }, true);
}
