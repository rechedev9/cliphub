import { NextResponse } from 'next/server';
import { callOrchestrator, forwardError, jobUrl, proxyStream, serviceUnavailable } from '../../../../_lib';

export const runtime = 'nodejs';

function videoUrl(jobId: string, round: string): string | null {
  return /^[1-9]\d{0,2}$/.test(round) ? jobUrl(jobId, `/cinematic/videos/${round}`) : null;
}

export async function GET(request: Request, { params }: { params: Promise<{ jobId: string; round: string }> }): Promise<Response> {
  const { jobId, round } = await params;
  const url = videoUrl(jobId, round);
  if (!url) return NextResponse.json({ error: 'invalid path' }, { status: 400 });
  return proxyStream(url, 'video/mp4', request);
}

export async function DELETE(_request: Request, { params }: { params: Promise<{ jobId: string; round: string }> }): Promise<Response> {
  const { jobId, round } = await params;
  const url = videoUrl(jobId, round);
  if (!url) return NextResponse.json({ error: 'invalid path' }, { status: 400 });
  const res = await callOrchestrator(url, { method: 'DELETE' });
  if (res === null) return serviceUnavailable();
  if (!res.ok) return forwardError(res);
  return new Response(null, { status: 204 });
}
