import { invoiceExportHttp } from "../../../../../../server/reports/invoice-export-http";

export const runtime = "nodejs";
export function POST(request: Request) { return invoiceExportHttp(request, "preview"); }
