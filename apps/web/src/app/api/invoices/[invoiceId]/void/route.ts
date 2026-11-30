import { NextResponse } from "next/server";
import {
  invoiceVoidCommandSchema, invoiceVoidQuerySchema, invoiceVoidReadSchema, invoiceVoidResultSchema,
} from "@salesmora/contracts";
import { readInvoiceVoid, voidInvoice } from "@salesmora/data";
import { enabledPermissions } from "../../../../../server/authorization/permissions";
import { bindInvoiceActorBody, bindInvoiceBody, invoiceHeaders, invoiceRequest } from "../../../../../server/invoices/http";
import { database } from "../../../../../server/workspaces/store";

type RouteContext = { params: Promise<{ invoiceId: string }> };

export function GET(request: Request, { params }: RouteContext) {
  return invoiceRequest(request, async identity => {
    const input = invoiceVoidQuerySchema.safeParse({ workspaceId: identity.workspaceId, invoiceId: (await params).invoiceId });
    if (!input.success) return NextResponse.json({ error: "This invoice is unavailable." }, { status: 404, headers: invoiceHeaders });
    const result = await readInvoiceVoid(database(), identity, enabledPermissions, input.data);
    return NextResponse.json(invoiceVoidReadSchema.parse(result), { headers: invoiceHeaders });
  });
}

export function POST(request: Request, { params }: RouteContext) {
  return invoiceRequest(request, async (identity, body) => {
    const invoiceId = (await params).invoiceId;
    if (!invoiceVoidQuerySchema.shape.invoiceId.safeParse(invoiceId).success) {
      return NextResponse.json({ error: "This invoice is unavailable." }, { status: 404, headers: invoiceHeaders });
    }
    const input = invoiceVoidCommandSchema.safeParse(bindInvoiceBody(
      bindInvoiceActorBody(body, identity), identity.workspaceId, invoiceId,
    ));
    if (!input.success) return NextResponse.json({ error: "Enter a reason for voiding.", code: "validation" }, {
      status: 422, headers: invoiceHeaders,
    });
    const result = await voidInvoice(database(), identity, enabledPermissions, input.data);
    return NextResponse.json(invoiceVoidResultSchema.parse(result), { headers: invoiceHeaders });
  }, true);
}
