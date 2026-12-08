import { NextResponse } from 'next/server';
import { requestedRenderRevision } from '@/lib/api/render-revision';
import { jobUrl, proxyStream } from '../../../../../../_lib';

export const runtime = 'nodejs';

const VARIANT_RE = /^[A-Za-z0-9][A-Za-z0-9_-]*$/;
const NAME_RE = /^[A-Za-z0-9._-]+$/;

export async function GET(
  request: Request,
  { params }: { params: Promise<{ jobId: string; variant: string; name: string }> },
): Promise<Response> {
  const { jobId, variant, name } = await params;
  if (!VARIANT_RE.test(variant) || !NAME_RE.test(name)) {
    return NextResponse.json({ error: 'invalid path' }, { status: 400 });
  }
  const revision = requestedRenderRevision(request);
  if (revision === null) {
    return NextResponse.json({ code: 'invalid_revision', error: 'invalid revision' }, { status: 400 });
  }
  const revId = revision.startsWith('/revisions/') ? revision.slice('/revisions/'.length) : '';
  const query = revId ? `?revision=${encodeURIComponent(revId)}` : '';
  const url = jobUrl(jobId, `/renders/${variant}/covers/${name}/thumbnail${query}`);
  if (!url) return NextResponse.json({ error: 'invalid job id' }, { status: 400 });
  return proxyStream(url, 'image/jpeg', request);
}
