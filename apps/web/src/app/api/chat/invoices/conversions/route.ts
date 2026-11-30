import { NextResponse } from "next/server";
import {
  invoiceConversionChatBindingSchema, invoiceConversionChatDecisionSchema, invoiceConversionChatResponseSchema,
} from "@salesmora/contracts";
import { operateInvoiceChatConversion, readInvoiceChatConversion } from "@salesmora/data";
import { invoiceHeaders, invoiceRequest } from "../../../../../server/invoices/http";
import { database } from "../../../../../server/workspaces/store";
import { enabledPermissions } from "../../../../../server/authorization/permissions";

export function GET(request: Request) {
  return invoiceRequest(request, async identity => {
    const binding = invoiceConversionChatBindingSchema.safeParse(Object.fromEntries(
      [...new URL(request.url).searchParams].filter(([key]) => key !== "workspace"),
    ));
    if (!binding.success) return NextResponse.json({ error: "Invalid conversion review." }, { status: 400, headers: invoiceHeaders });
    const view = await readInvoiceChatConversion(database(), identity, enabledPermissions, binding.data);
    return NextResponse.json(invoiceConversionChatResponseSchema.parse({ view }), { headers: invoiceHeaders });
  });
}

export function POST(request: Request) {
  return invoiceRequest(request, async (identity, body) => {
    const input = invoiceConversionChatDecisionSchema.safeParse(body);
    if (!input.success || input.data.workspaceId !== identity.workspaceId)
      return NextResponse.json({ error: "Invalid conversion review." }, { status: 400, headers: invoiceHeaders });
    const result = await operateInvoiceChatConversion(database(), identity, enabledPermissions, input.data);
    return NextResponse.json(invoiceConversionChatResponseSchema.parse(result), { headers: invoiceHeaders });
  }, true);
}
