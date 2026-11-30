import { NextResponse } from "next/server";
import {
  invoicePaymentMutationResultSchema,
  invoicePaymentMutationSchema,
  invoicePaymentReadQuerySchema,
  invoicePaymentReadSchema,
} from "@salesmora/contracts";
import { mutateInvoicePayment, readInvoicePayment } from "@salesmora/data";
import { enabledPermissions } from "../../../../../server/authorization/permissions";
import {
  bindInvoiceActorBody,
  bindInvoiceBody,
  invoiceHeaders,
  invoiceRequest,
} from "../../../../../server/invoices/http";
import { database } from "../../../../../server/workspaces/store";

type RouteContext = { params: Promise<{ invoiceId: string }> };

export function GET(request: Request, { params }: RouteContext) {
  return invoiceRequest(request, async identity => {
    const { invoiceId } = await params;
    const input = invoicePaymentReadQuerySchema.safeParse({
      workspaceId: identity.workspaceId,
      invoiceId,
    });
    if (!input.success) {
      return NextResponse.json({ error: "This invoice is unavailable." }, {
        status: 404,
        headers: invoiceHeaders,
      });
    }
    const result = await readInvoicePayment(
      database(),
      identity,
      enabledPermissions,
      input.data,
    );
    return NextResponse.json(invoicePaymentReadSchema.parse(result), {
      headers: invoiceHeaders,
    });
  });
}

export function POST(request: Request, { params }: RouteContext) {
  return invoiceRequest(request, async (identity, body) => {
    const { invoiceId } = await params;
    if (!invoicePaymentReadQuerySchema.shape.invoiceId.safeParse(invoiceId).success) {
      return NextResponse.json({ error: "This invoice is unavailable." }, {
        status: 404,
        headers: invoiceHeaders,
      });
    }
    const bound = bindInvoiceBody(
      bindInvoiceActorBody(body, identity),
      identity.workspaceId,
      invoiceId,
    );
    const input = invoicePaymentMutationSchema.safeParse(bound);
    if (!input.success) {
      return NextResponse.json({ error: "Check the payment details and try again.", code: "validation" }, {
        status: 422,
        headers: invoiceHeaders,
      });
    }
    const result = await mutateInvoicePayment(
      database(),
      identity,
      enabledPermissions,
      input.data,
    );
    return NextResponse.json(invoicePaymentMutationResultSchema.parse(result), {
      headers: invoiceHeaders,
    });
  }, true);
}
