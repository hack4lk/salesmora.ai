import { NextResponse } from "next/server";
import { invoiceIssuanceReviewLogoQuerySchema } from "@salesmora/contracts";
import { createStorageAdapter, readInvoiceIssuanceReviewLogo } from "@salesmora/data";
import { enabledPermissions } from "../../../../../server/authorization/permissions";
import { invoiceHeaders, invoiceRequest } from "../../../../../server/invoices/http";
import { database } from "../../../../../server/workspaces/store";

type RouteContext = { params: Promise<{ invoiceId: string }> };

export function GET(request: Request, { params }: RouteContext) {
  return invoiceRequest(request, async identity => {
    const { invoiceId } = await params;
    const search = new URL(request.url).searchParams;
    const versions = search.getAll("version"), hashes = search.getAll("reviewHash");
    const version = versions[0];
    const input = invoiceIssuanceReviewLogoQuerySchema.safeParse({
      workspaceId: identity.workspaceId, invoiceId,
      version: versions.length === 1 && /^[1-9]\d*$/.test(version) ? Number(version) : NaN,
      reviewHash: hashes.length === 1 ? hashes[0] : null,
    });
    if (!input.success) return NextResponse.json({ error: "This logo is unavailable." }, { status: 404, headers: invoiceHeaders });
    const image = await readInvoiceIssuanceReviewLogo(database(), createStorageAdapter(), identity, enabledPermissions, input.data);
    return new NextResponse(new Uint8Array(image), {
      headers: { ...invoiceHeaders, "Content-Type": "image/webp", "X-Content-Type-Options": "nosniff" },
    });
  });
}
