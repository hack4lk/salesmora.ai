import { NextResponse } from "next/server";
import {
  invoiceIssueChatBindingSchema, invoiceIssueChatDecisionSchema, invoiceIssueChatResponseSchema,
} from "@salesmora/contracts";
import { operateInvoiceChatIssue, readInvoiceChatIssue } from "@salesmora/data";
import { invoiceHeaders, invoiceRequest } from "../../../../../server/invoices/http";
import { database } from "../../../../../server/workspaces/store";
import { enabledPermissions } from "../../../../../server/authorization/permissions";

export function GET(request: Request) {
  return invoiceRequest(request, async identity => {
    const binding = invoiceIssueChatBindingSchema.safeParse(Object.fromEntries(
      [...new URL(request.url).searchParams].filter(([key]) => key !== "workspace"),
    ));
    if (!binding.success) return NextResponse.json({ error: "Invalid issuance review." }, { status: 400, headers: invoiceHeaders });
    const view = await readInvoiceChatIssue(database(), identity, enabledPermissions, binding.data);
    return NextResponse.json(invoiceIssueChatResponseSchema.parse({ view }), { headers: invoiceHeaders });
  });
}

export function POST(request: Request) {
  return invoiceRequest(request, async (identity, body) => {
    const input = invoiceIssueChatDecisionSchema.safeParse(body);
    if (!input.success || input.data.workspaceId !== identity.workspaceId)
      return NextResponse.json({ error: "Invalid issuance review." }, { status: 400, headers: invoiceHeaders });
    const result = await operateInvoiceChatIssue(database(), identity, enabledPermissions, input.data);
    return NextResponse.json(invoiceIssueChatResponseSchema.parse(result), { headers: invoiceHeaders });
  }, true);
}
