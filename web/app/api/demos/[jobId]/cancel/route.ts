import { localCancelJob } from '../../_local';

export const runtime = 'nodejs';

export async function POST(_request: Request, { params }: { params: Promise<{ jobId: string }> }): Promise<Response> {
  const { jobId } = await params;
  return localCancelJob(jobId);
}
