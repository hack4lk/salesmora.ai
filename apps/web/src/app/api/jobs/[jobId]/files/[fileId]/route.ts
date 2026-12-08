import { downloadFile, removeFile } from '../../../../../../server/files/http';

type Params = { params: Promise<{ jobId: string; fileId: string }> };
export async function GET(request: Request, { params }: Params) {
  const { jobId, fileId } = await params;
  return downloadFile(request, { kind: 'job', id: jobId }, fileId);
}
export async function DELETE(request: Request, { params }: Params) {
  const { jobId, fileId } = await params;
  return removeFile(request, { kind: 'job', id: jobId }, fileId);
}
