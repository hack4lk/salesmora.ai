import { NextResponse } from "next/server";
import {
  invoiceSendChatBindingSchema, invoiceSendChatDecisionSchema, invoiceSendChatResponseSchema,
} from "@salesmora/contracts";
import { operateInvoiceChatSend, readInvoiceChatSend } from "@salesmora/data";
import { invoiceHeaders, invoiceRequest } from "../../../../../server/invoices/http";
import { database } from "../../../../../server/workspaces/store";
import { enabledPermissions } from "../../../../../server/authorization/permissions";

export function GET(request: Request) {
  return invoiceRequest(request, async identity => {
    const binding = invoiceSendChatBindingSchema.safeParse(Object.fromEntries(
      [...new URL(request.url).searchParams].filter(([key]) => key !== "workspace"),
    ));
    if (!binding.success) return NextResponse.json({ error: "Invalid delivery review." }, { status: 400, headers: invoiceHeaders });
    const view = await readInvoiceChatSend(database(), identity, enabledPermissions, binding.data);
    return NextResponse.json(invoiceSendChatResponseSchema.parse({ view }), { headers: invoiceHeaders });
  });
}
export function POST(request: Request) {
  return invoiceRequest(request, async (identity, body) => {
    const input = invoiceSendChatDecisionSchema.safeParse(body);
    if (!input.success || input.data.workspaceId !== identity.workspaceId)
      return NextResponse.json({ error: "Invalid delivery review." }, { status: 400, headers: invoiceHeaders });
    const result = await operateInvoiceChatSend(database(), identity, enabledPermissions, input.data);
    return NextResponse.json(invoiceSendChatResponseSchema.parse(result), { headers: invoiceHeaders });
  }, true);
}
