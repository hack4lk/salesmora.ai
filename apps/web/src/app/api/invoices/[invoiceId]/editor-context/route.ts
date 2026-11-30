import { NextResponse } from "next/server";
import { updateInvoiceDraftSchema } from "@salesmora/contracts";
import { readInvoiceDraftEditorContext } from "@salesmora/data";
import { enabledPermissions } from "../../../../../server/authorization/permissions";
import { invoiceHeaders, invoiceRequest } from "../../../../../server/invoices/http";
import { database } from "../../../../../server/workspaces/store";

type RouteContext = { params: Promise<{ invoiceId: string }> };

export function GET(request: Request, { params }: RouteContext) {
  return invoiceRequest(request, async identity => {
    const { invoiceId } = await params;
    if (!updateInvoiceDraftSchema.shape.invoiceId.safeParse(invoiceId).success) {
      return NextResponse.json({ error: "This invoice is unavailable." }, { status: 404, headers: invoiceHeaders });
    }
    const result = await readInvoiceDraftEditorContext(database(), identity, enabledPermissions, { workspaceId: identity.workspaceId, invoiceId });
    return NextResponse.json(result, { headers: invoiceHeaders });
  });
}
