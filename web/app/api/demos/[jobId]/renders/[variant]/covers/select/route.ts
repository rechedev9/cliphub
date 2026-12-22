import { NextResponse } from 'next/server';
import { MAX_RENDER_CONTROL_BODY_BYTES, readBoundedText } from '@/lib/api/bounded-request-body';
import { pinRenderRevision, requestedRenderRevision } from '@/lib/api/render-revision';
import { callOrchestrator, forwardError, jobUrl, mutationHeaders, serviceUnavailable } from '../../../../../_lib';

export const runtime = 'nodejs';

const VARIANT_RE = /^[A-Za-z0-9][A-Za-z0-9_-]*$/;

export async function POST(
  request: Request,
  { params }: { params: Promise<{ jobId: string; variant: string }> },
): Promise<Response> {
  const { jobId, variant } = await params;
  if (!VARIANT_RE.test(variant)) return NextResponse.json({ error: 'invalid variant' }, { status: 400 });
  if (requestedRenderRevision(request) === null) {
    return NextResponse.json({ code: 'invalid_revision', error: 'invalid revision' }, { status: 400 });
  }
  const revision = new URL(request.url).searchParams.get('revision');
  const url = jobUrl(jobId, pinRenderRevision(`/renders/${variant}/covers/select`, revision ?? undefined));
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
  return NextResponse.json((await res.json()) as unknown);
}
