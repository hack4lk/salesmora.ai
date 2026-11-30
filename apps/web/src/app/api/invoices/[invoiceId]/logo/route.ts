import { NextResponse } from "next/server";
import { invoiceIssuanceReviewQuerySchema } from "@salesmora/contracts";
import { createStorageAdapter, readIssuedInvoiceLogo } from "@salesmora/data";
import { enabledPermissions } from "../../../../../server/authorization/permissions";
import { invoiceHeaders, invoiceRequest } from "../../../../../server/invoices/http";
import { database } from "../../../../../server/workspaces/store";

type RouteContext = { params: Promise<{ invoiceId: string }> };

export function GET(request: Request, { params }: RouteContext) {
  return invoiceRequest(request, async identity => {
    const { invoiceId } = await params;
    const input = invoiceIssuanceReviewQuerySchema.safeParse({ workspaceId: identity.workspaceId, invoiceId });
    if (!input.success) return NextResponse.json({ error: "This logo is unavailable." }, { status: 404, headers: invoiceHeaders });
    const image = await readIssuedInvoiceLogo(database(), createStorageAdapter(), identity, enabledPermissions, input.data);
    return new NextResponse(new Uint8Array(image), {
      headers: { ...invoiceHeaders, "Content-Type": "image/webp", "X-Content-Type-Options": "nosniff" },
    });
  });
}
