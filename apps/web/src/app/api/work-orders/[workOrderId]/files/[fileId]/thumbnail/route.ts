import { thumbnailFile } from '../../../../../../../server/files/http';

type Params = { params: Promise<{ workOrderId: string; fileId: string }> };
export async function GET(request: Request, { params }: Params) {
  const { workOrderId, fileId } = await params;
  return thumbnailFile(request, { kind: 'work_order', id: workOrderId }, fileId);
}
