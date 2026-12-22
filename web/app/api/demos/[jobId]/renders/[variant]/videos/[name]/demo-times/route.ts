import { NextResponse } from 'next/server';
import { requestedRenderRevision } from '@/lib/api/render-revision';
import { callOrchestrator, forwardError, jobUrl, serviceUnavailable } from '../../../../../../_lib';

export const runtime = 'nodejs';

const VARIANT_RE = /^[A-Za-z0-9][A-Za-z0-9_-]*$/;
const NAME_RE = /^[A-Za-z0-9._-]+$/;

export async function GET(
  request: Request,
  { params }: { params: Promise<{ jobId: string; variant: string; name: string }> },
): Promise<Response> {
  const { jobId, variant, name } = await params;
  const revision = requestedRenderRevision(request);
  if (revision === null) return NextResponse.json({ code: 'invalid_revision', error: 'invalid revision' }, { status: 400 });
  if (!VARIANT_RE.test(variant) || !NAME_RE.test(name)) {
    return NextResponse.json({ error: 'invalid path' }, { status: 400 });
  }
  const upstream = jobUrl(jobId, `/renders/${variant}/videos/${name}/demo-times${revision.replace('/revisions/', '?revision=')}`);
  if (!upstream) return NextResponse.json({ error: 'invalid job id' }, { status: 400 });
  const response = await callOrchestrator(upstream, { cache: 'no-store' });
  if (response === null) return serviceUnavailable();
  if (!response.ok) return forwardError(response);
  return NextResponse.json((await response.json()) as unknown, { headers: { 'cache-control': 'no-store' } });
}
