import { NextResponse } from 'next/server';
import { readBoundedText } from '@/lib/api/bounded-request-body';
import { callOrchestrator, forwardError, jobUrl, serviceUnavailable } from '../../../../_lib';

export const runtime = 'nodejs';

const SEGMENT_ID_RE = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;

export async function PUT(
  request: Request,
  { params }: { params: Promise<{ jobId: string; segmentId: string }> },
): Promise<Response> {
  const { jobId, segmentId } = await params;
  if (!SEGMENT_ID_RE.test(segmentId)) {
    return NextResponse.json({ error: 'invalid segment id' }, { status: 400 });
  }
  const url = jobUrl(jobId, `/moments/${encodeURIComponent(segmentId)}/feedback`);
  if (!url) return NextResponse.json({ error: 'invalid job id' }, { status: 400 });

  const incoming = await readBoundedText(request);
  if (!incoming.ok) return NextResponse.json({ error: incoming.error }, { status: incoming.status });

  const res = await callOrchestrator(url, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: incoming.text,
  });
  if (res === null) return serviceUnavailable();
  if (!res.ok) return forwardError(res);

  const body: unknown = await res.json();
  return NextResponse.json(body);
}

export async function DELETE(
  _request: Request,
  { params }: { params: Promise<{ jobId: string; segmentId: string }> },
): Promise<Response> {
  const { jobId, segmentId } = await params;
  if (!SEGMENT_ID_RE.test(segmentId)) {
    return NextResponse.json({ error: 'invalid segment id' }, { status: 400 });
  }
  const url = jobUrl(jobId, `/moments/${encodeURIComponent(segmentId)}/feedback`);
  if (!url) return NextResponse.json({ error: 'invalid job id' }, { status: 400 });

  const res = await callOrchestrator(url, { method: 'DELETE' });
  if (res === null) return serviceUnavailable();
  if (!res.ok) return forwardError(res);

  const body: unknown = await res.json();
  return NextResponse.json(body);
}
