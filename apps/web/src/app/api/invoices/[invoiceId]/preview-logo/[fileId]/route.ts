import { NextResponse } from "next/server";
import { invoicePreviewLogoQuerySchema } from "@salesmora/contracts";
import { createStorageAdapter, readInvoicePreviewLogo } from "@salesmora/data";
import { enabledPermissions } from "../../../../../../server/authorization/permissions";
import { invoiceHeaders, invoiceRequest } from "../../../../../../server/invoices/http";
import { database } from "../../../../../../server/workspaces/store";

export function GET(request: Request, { params }: { params: Promise<{ invoiceId: string; fileId: string }> }) {
  return invoiceRequest(request, async identity => {
    const input = invoicePreviewLogoQuerySchema.safeParse({ ...await params, workspaceId: identity.workspaceId });
    if (!input.success) return NextResponse.json({ error: "This logo is unavailable." }, { status: 404, headers: invoiceHeaders });
    const image = await readInvoicePreviewLogo(database(), createStorageAdapter(), identity, enabledPermissions, input.data);
    return new NextResponse(new Uint8Array(image), {
      headers: { ...invoiceHeaders, "Content-Type": "image/webp", "X-Content-Type-Options": "nosniff" },
    });
  });
}
