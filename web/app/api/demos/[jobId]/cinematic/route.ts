import { NextResponse } from 'next/server';
import { MAX_RENDER_CONTROL_BODY_BYTES, readBoundedText } from '@/lib/api/bounded-request-body';
import { callOrchestrator, forwardError, jobUrl, mutationHeaders, serviceUnavailable } from '../../_lib';

export const runtime = 'nodejs';

export async function GET(_request: Request, { params }: { params: Promise<{ jobId: string }> }): Promise<Response> {
  const { jobId } = await params;
  const url = jobUrl(jobId, '/cinematic');
  if (!url) return NextResponse.json({ error: 'invalid job id' }, { status: 400 });
  const res = await callOrchestrator(url, { cache: 'no-store' });
  if (res === null) return serviceUnavailable();
  if (!res.ok) return forwardError(res);
  const body: unknown = await res.json();
  return NextResponse.json(body, { headers: { 'cache-control': 'no-store' } });
}

export async function POST(request: Request, { params }: { params: Promise<{ jobId: string }> }): Promise<Response> {
  const { jobId } = await params;
  const url = jobUrl(jobId, '/cinematic');
  if (!url) return NextResponse.json({ error: 'invalid job id' }, { status: 400 });
  const incoming = await readBoundedText(request, MAX_RENDER_CONTROL_BODY_BYTES);
  if (!incoming.ok) return NextResponse.json({ error: incoming.error }, { status: incoming.status });
  const res = await callOrchestrator(url, {
    method: 'POST',
    headers: { ...mutationHeaders(), 'Content-Type': 'application/json' },
    body: incoming.text,
  });
  if (res === null) return serviceUnavailable();
  if (!res.ok) return forwardError(res);
  const body: unknown = await res.json();
  return NextResponse.json(body, { status: 202 });
}
