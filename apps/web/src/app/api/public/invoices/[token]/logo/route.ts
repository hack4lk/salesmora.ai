import { NextResponse } from "next/server";
import { publicInvoiceHeaders, publicInvoiceLogo } from "../../../../../../server/invoices/public";

export const dynamic = "force-dynamic";

export async function GET(_request: Request, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const result = await publicInvoiceLogo(token);
  if (result.state !== "ready") {
    return NextResponse.json({ error: "This invoice logo is unavailable." }, {
      status: result.status,
      headers: {
        ...publicInvoiceHeaders,
        ...(result.status === 429 ? { "Retry-After": "60" } : {}),
      },
    });
  }
  return new NextResponse(new Uint8Array(result.image), {
    headers: { ...publicInvoiceHeaders, "Content-Type": "image/webp" },
  });
}
