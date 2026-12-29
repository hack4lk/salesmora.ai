import { NextResponse } from "next/server";
import { deleteInvoiceDraftSchema, invoiceDraftDeleteResultSchema, updateInvoiceDraftSchema } from "@salesmora/contracts";
import { deleteInvoiceDraft, readInvoiceDraft, updateInvoiceDraft } from "@salesmora/data";
import { enabledPermissions } from "../../../../server/authorization/permissions";
import { bindInvoiceBody, bindInvoiceActorBody, invoiceHeaders, invoiceRequest } from "../../../../server/invoices/http";
import { database } from "../../../../server/workspaces/store";

type RouteContext = { params: Promise<{ invoiceId: string }> };

export function GET(request: Request, { params }: RouteContext) {
  return invoiceRequest(request, async identity => {
    const { invoiceId } = await params;
    if (!updateInvoiceDraftSchema.shape.invoiceId.safeParse(invoiceId).success) {
      return NextResponse.json({ error: "This invoice is unavailable." }, { status: 404, headers: invoiceHeaders });
    }
    const result = await readInvoiceDraft(database(), identity, enabledPermissions, { workspaceId: identity.workspaceId, invoiceId });
    return NextResponse.json(result, { headers: invoiceHeaders });
  });
}

export function PATCH(request: Request, { params }: RouteContext) {
  return invoiceRequest(request, async (identity, body) => {
    const { invoiceId } = await params;
    if (!updateInvoiceDraftSchema.shape.invoiceId.safeParse(invoiceId).success) {
      return NextResponse.json({ error: "This invoice is unavailable." }, { status: 404, headers: invoiceHeaders });
    }
    const input = updateInvoiceDraftSchema.safeParse(bindInvoiceBody(bindInvoiceActorBody(body, identity), identity.workspaceId, invoiceId));
    if (!input.success) return NextResponse.json({ error: "Check the invoice details and try again.", code: "validation" }, { status: 422, headers: invoiceHeaders });
    const result = await updateInvoiceDraft(database(), identity, enabledPermissions, input.data);
    return NextResponse.json(result, { headers: invoiceHeaders });
  }, true);
}

export function DELETE(request: Request, { params }: RouteContext) {
  return invoiceRequest(request, async (identity, body) => {
    const { invoiceId } = await params;
    if (!deleteInvoiceDraftSchema.shape.invoiceId.safeParse(invoiceId).success) {
      return NextResponse.json({ error: "This invoice is unavailable." }, { status: 404, headers: invoiceHeaders });
    }
    const input = deleteInvoiceDraftSchema.safeParse(bindInvoiceBody(bindInvoiceActorBody(body, identity), identity.workspaceId, invoiceId));
    if (!input.success) return NextResponse.json({ error: "Check the invoice details and try again.", code: "validation" }, { status: 422, headers: invoiceHeaders });
    const result = await deleteInvoiceDraft(database(), identity, enabledPermissions, input.data);
    return NextResponse.json(invoiceDraftDeleteResultSchema.parse(result), { headers: invoiceHeaders });
  }, true);
}
