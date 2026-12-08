import { thumbnailFile } from '../../../../../../../server/files/http';

type Params = { params: Promise<{ jobId: string; fileId: string }> };
export async function GET(request: Request, { params }: Params) {
  const { jobId, fileId } = await params;
  return thumbnailFile(request, { kind: 'job', id: jobId }, fileId);
}
