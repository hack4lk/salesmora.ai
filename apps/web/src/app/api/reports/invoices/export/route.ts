import { invoiceExportHttp } from "../../../../../server/reports/invoice-export-http";

export const runtime = "nodejs";
export const maxDuration = 40;
export function POST(request: Request) { return invoiceExportHttp(request, "download"); }
