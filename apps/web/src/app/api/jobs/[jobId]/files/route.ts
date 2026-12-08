import { listFiles, uploadFile } from '../../../../../server/files/http';

type Params = { params: Promise<{ jobId: string }> };
export async function GET(request: Request, { params }: Params) {
  return listFiles(request, { kind: 'job', id: (await params).jobId });
}
export async function POST(request: Request, { params }: Params) {
  return uploadFile(request, { kind: 'job', id: (await params).jobId });
}
