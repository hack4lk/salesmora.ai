import { NextResponse } from "next/server";
import {
  invoiceIssuanceReviewQuerySchema,
  invoicePublicLinkResultSchema,
  invoicePublicTokenSchema,
} from "@salesmora/contracts";
import { createInvoicePublicLink } from "@salesmora/data";
import { enabledPermissions } from "../../../../../server/authorization/permissions";
import { bindInvoiceBody, invoiceHeaders, invoiceRequest } from "../../../../../server/invoices/http";
import { database } from "../../../../../server/workspaces/store";

type RouteContext = { params: Promise<{ invoiceId: string }> };

export function POST(request: Request, { params }: RouteContext) {
  return invoiceRequest(request, async (identity, body) => {
    const { invoiceId } = await params;
    if (!invoiceIssuanceReviewQuerySchema.shape.invoiceId.safeParse(invoiceId).success) {
      return NextResponse.json({ error: "This invoice is unavailable." }, {
        status: 404,
        headers: invoiceHeaders,
      });
    }
    const input = invoiceIssuanceReviewQuerySchema.safeParse(
      bindInvoiceBody(body, identity.workspaceId, invoiceId),
    );
    if (!input.success) {
      return NextResponse.json({ error: "This invoice link is unavailable.", code: "validation" }, {
        status: 422,
        headers: invoiceHeaders,
      });
    }
    const result = await createInvoicePublicLink(database(), identity, enabledPermissions, input.data);
    const token = invoicePublicTokenSchema.parse(result.token);
    return NextResponse.json(invoicePublicLinkResultSchema.parse({
      path: `/i/${token}`,
    }), { headers: invoiceHeaders });
  }, true);
}
