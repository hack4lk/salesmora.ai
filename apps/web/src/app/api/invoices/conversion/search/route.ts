import { NextResponse } from "next/server";
import { invoiceConversionSearchQuerySchema, invoiceConversionSearchResultsSchema } from "@salesmora/contracts";
import { searchInvoiceConversionEstimates } from "@salesmora/data";
import { enabledPermissions } from "../../../../../server/authorization/permissions";
import { invoiceHeaders, invoiceRequest } from "../../../../../server/invoices/http";
import { database } from "../../../../../server/workspaces/store";

export function GET(request: Request) {
  return invoiceRequest(request, async identity => {
    const params = new URL(request.url).searchParams;
    const input = invoiceConversionSearchQuerySchema.safeParse({
      workspaceId: identity.workspaceId, q: params.get("q") ?? "",
      ...(params.has("customerId") ? { customerId: params.get("customerId") } : {}),
    });
    if (!input.success) {
      return NextResponse.json({ error: "Check the search details and try again." }, { status: 422, headers: invoiceHeaders });
    }
    const results = await searchInvoiceConversionEstimates(database(), identity, enabledPermissions, input.data);
    return NextResponse.json(invoiceConversionSearchResultsSchema.parse(results), { headers: invoiceHeaders });
  });
}
