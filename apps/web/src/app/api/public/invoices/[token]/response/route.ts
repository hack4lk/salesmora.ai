import { publicInvoiceDecision } from "../../../../../../server/invoices/public";

export const dynamic = "force-dynamic";

export async function POST(request: Request, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  return publicInvoiceDecision(request, token);
}
