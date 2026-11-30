import { NextResponse } from "next/server";
import {
  invoicePaymentChatBindingSchema, invoicePaymentChatDecisionSchema, invoicePaymentChatResponseSchema,
} from "@salesmora/contracts";
import { operateInvoiceChatPayment, readInvoiceChatPayment } from "@salesmora/data";
import { invoiceHeaders, invoiceRequest } from "../../../../../server/invoices/http";
import { database } from "../../../../../server/workspaces/store";
import { enabledPermissions } from "../../../../../server/authorization/permissions";

export function GET(request: Request) {
  return invoiceRequest(request, async identity => {
    const binding = invoicePaymentChatBindingSchema.safeParse(Object.fromEntries(
      [...new URL(request.url).searchParams].filter(([key]) => key !== "workspace"),
    ));
    if (!binding.success) return NextResponse.json({ error: "Invalid payment review." }, { status: 400, headers: invoiceHeaders });
    const view = await readInvoiceChatPayment(database(), identity, enabledPermissions, binding.data);
    return NextResponse.json(invoicePaymentChatResponseSchema.parse({ view }), { headers: invoiceHeaders });
  });
}

export function POST(request: Request) {
  return invoiceRequest(request, async (identity, body) => {
    const input = invoicePaymentChatDecisionSchema.safeParse(body);
    if (!input.success || input.data.workspaceId !== identity.workspaceId)
      return NextResponse.json({ error: "Invalid payment review." }, { status: 400, headers: invoiceHeaders });
    const result = await operateInvoiceChatPayment(database(), identity, enabledPermissions, input.data);
    return NextResponse.json(invoicePaymentChatResponseSchema.parse(result), { headers: invoiceHeaders });
  }, true);
}
