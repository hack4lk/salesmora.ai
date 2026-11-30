import { NextResponse } from "next/server";
import { invoiceConversionCommandSchema, invoiceConversionResultSchema } from "@salesmora/contracts";
import { convertEstimateToInvoiceDraft } from "@salesmora/data";
import { enabledPermissions } from "../../../../server/authorization/permissions";
import { bindInvoiceActorBody, invoiceHeaders, invoiceRequest } from "../../../../server/invoices/http";
import { database } from "../../../../server/workspaces/store";

export function POST(request: Request) {
  return invoiceRequest(request, async (identity, body) => {
    const input = invoiceConversionCommandSchema.safeParse(bindInvoiceActorBody(body, identity));
    if (!input.success) {
      return NextResponse.json({ error: "Check the conversion details and try again.", code: "validation" },
        { status: 422, headers: invoiceHeaders });
    }
    const result = await convertEstimateToInvoiceDraft(database(), identity, enabledPermissions, input.data);
    return NextResponse.json(invoiceConversionResultSchema.parse(result),
      { headers: invoiceHeaders });
  }, true);
}
