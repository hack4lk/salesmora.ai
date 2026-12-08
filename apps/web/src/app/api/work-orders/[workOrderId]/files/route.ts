import { listFiles, uploadFile } from '../../../../../server/files/http';

type Params = { params: Promise<{ workOrderId: string }> };
export async function GET(request: Request, { params }: Params) {
  return listFiles(request, { kind: 'work_order', id: (await params).workOrderId });
}
export async function POST(request: Request, { params }: Params) {
  return uploadFile(request, { kind: 'work_order', id: (await params).workOrderId });
}
