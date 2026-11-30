import { NextResponse } from "next/server";
import {
  invoiceVoidChatBindingSchema, invoiceVoidChatDecisionSchema, invoiceVoidChatResponseSchema,
} from "@salesmora/contracts";
import { operateInvoiceChatVoid, readInvoiceChatVoid } from "@salesmora/data";
import { invoiceHeaders, invoiceRequest } from "../../../../../server/invoices/http";
import { database } from "../../../../../server/workspaces/store";
import { enabledPermissions } from "../../../../../server/authorization/permissions";

export function GET(request: Request) {
  return invoiceRequest(request, async identity => {
    const binding = invoiceVoidChatBindingSchema.safeParse(Object.fromEntries(
      [...new URL(request.url).searchParams].filter(([key]) => key !== "workspace"),
    ));
    if (!binding.success) return NextResponse.json({ error: "Invalid invoice review." }, { status: 400, headers: invoiceHeaders });
    const view = await readInvoiceChatVoid(database(), identity, enabledPermissions, binding.data);
    return NextResponse.json(invoiceVoidChatResponseSchema.parse({ view }), { headers: invoiceHeaders });
  });
}

export function POST(request: Request) {
  return invoiceRequest(request, async (identity, body) => {
    const input = invoiceVoidChatDecisionSchema.safeParse(body);
    if (!input.success || input.data.workspaceId !== identity.workspaceId)
      return NextResponse.json({ error: "Invalid invoice review." }, { status: 400, headers: invoiceHeaders });
    const result = await operateInvoiceChatVoid(database(), identity, enabledPermissions, input.data);
    return NextResponse.json(invoiceVoidChatResponseSchema.parse(result), { headers: invoiceHeaders });
  }, true);
}
