import { NextResponse } from "next/server";
import { invoiceCreationContextSchema } from "@salesmora/contracts";
import { readInvoiceCreationSeed } from "@salesmora/data";
import { enabledPermissions } from "../../../../server/authorization/permissions";
import { invoiceHeaders, invoiceRequest } from "../../../../server/invoices/http";
import { database } from "../../../../server/workspaces/store";

export function GET(request: Request) {
  return invoiceRequest(request, async identity => {
    const params = new URL(request.url).searchParams;
    const input = invoiceCreationContextSchema.safeParse({
      workspaceId: identity.workspaceId, customerId: params.get("customerId"),
      parentType: params.get("parentType"), parentId: params.get("parentId"),
    });
    if (!input.success) return NextResponse.json({ error: "Check the selected customer and record." }, { status: 422, headers: invoiceHeaders });
    return NextResponse.json(await readInvoiceCreationSeed(database(), identity, enabledPermissions, input.data), { headers: invoiceHeaders });
  });
}
