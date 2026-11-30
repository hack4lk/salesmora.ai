import { NextResponse } from "next/server";
import { invoiceIntakeQuerySchema } from "@salesmora/contracts";
import { readInvoiceIntake } from "@salesmora/data";
import { enabledPermissions } from "../../../../server/authorization/permissions";
import { invoiceHeaders, invoiceRequest } from "../../../../server/invoices/http";
import { database } from "../../../../server/workspaces/store";

export function GET(request: Request) {
  return invoiceRequest(request, async identity => {
    const params = new URL(request.url).searchParams;
    const input = invoiceIntakeQuerySchema.safeParse({
      workspaceId: identity.workspaceId, kind: params.get("kind"), q: params.get("q") ?? "",
      ...(params.has("customerId") ? { customerId: params.get("customerId") } : {}),
    });
    if (!input.success) return NextResponse.json({ error: "Check the search details and try again." }, { status: 422, headers: invoiceHeaders });
    return NextResponse.json(await readInvoiceIntake(database(), identity, enabledPermissions, input.data), { headers: invoiceHeaders });
  });
}
