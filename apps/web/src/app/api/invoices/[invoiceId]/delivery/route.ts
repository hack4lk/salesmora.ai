import { NextResponse } from "next/server";
import {
  invoiceDeliveryQueueResultSchema,
  invoiceDeliveryReadSchema,
  invoiceDeliveryRequestSchema,
  invoiceIssuanceReviewQuerySchema,
} from "@salesmora/contracts";
import { createInvoiceDelivery, readInvoiceDelivery } from "@salesmora/data";
import { enabledPermissions } from "../../../../../server/authorization/permissions";
import { bindInvoiceActorBody, bindInvoiceBody, invoiceHeaders, invoiceRequest } from "../../../../../server/invoices/http";
import { database } from "../../../../../server/workspaces/store";

type RouteContext = { params: Promise<{ invoiceId: string }> };

export function GET(request: Request, { params }: RouteContext) {
  return invoiceRequest(request, async identity => {
    const { invoiceId } = await params;
    const input = invoiceIssuanceReviewQuerySchema.safeParse({
      workspaceId: identity.workspaceId,
      invoiceId,
    });
    if (!input.success) {
      return NextResponse.json({ error: "This invoice is unavailable." }, {
        status: 404,
        headers: invoiceHeaders,
      });
    }
    const result = await readInvoiceDelivery(database(), identity, enabledPermissions, input.data);
    return NextResponse.json(invoiceDeliveryReadSchema.parse(result), { headers: invoiceHeaders });
  });
}

export function POST(request: Request, { params }: RouteContext) {
  return invoiceRequest(request, async (identity, body) => {
    const { invoiceId } = await params;
    if (!invoiceDeliveryRequestSchema.shape.invoiceId.safeParse(invoiceId).success) {
      return NextResponse.json({ error: "This invoice is unavailable." }, {
        status: 404,
        headers: invoiceHeaders,
      });
    }
    const bound = bindInvoiceBody(bindInvoiceActorBody(body, identity), identity.workspaceId, invoiceId);
    const input = invoiceDeliveryRequestSchema.safeParse(bound);
    if (!input.success) {
      return NextResponse.json({ error: "Check the delivery email and try again.", code: "validation" }, {
        status: 422,
        headers: invoiceHeaders,
      });
    }
    const result = await createInvoiceDelivery(database(), identity, enabledPermissions, input.data);
    return NextResponse.json(invoiceDeliveryQueueResultSchema.parse(result), { headers: invoiceHeaders });
  }, true);
}
