import { downloadFile, removeFile } from '../../../../../../server/files/http';

type Params = { params: Promise<{ workOrderId: string; fileId: string }> };
export async function GET(request: Request, { params }: Params) {
  const { workOrderId, fileId } = await params;
  return downloadFile(request, { kind: 'work_order', id: workOrderId }, fileId);
}
export async function DELETE(request: Request, { params }: Params) {
  const { workOrderId, fileId } = await params;
  return removeFile(request, { kind: 'work_order', id: workOrderId }, fileId);
}
