import { NextResponse } from 'next/server';
import { callOrchestrator, forwardError, jobUrl, mutationHeaders, serviceUnavailable } from '../../../_lib';

export const runtime = 'nodejs';

export async function POST(_request: Request, { params }: { params: Promise<{ jobId: string }> }): Promise<Response> {
  const { jobId } = await params;
  const url = jobUrl(jobId, '/cinematic/cancel');
  if (!url) return NextResponse.json({ error: 'invalid job id' }, { status: 400 });
  const res = await callOrchestrator(url, { method: 'POST', headers: { ...mutationHeaders() } });
  if (res === null) return serviceUnavailable();
  if (!res.ok) return forwardError(res);
  return NextResponse.json((await res.json()) as unknown);
}
