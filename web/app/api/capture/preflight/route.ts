import { NextResponse, type NextRequest } from 'next/server';
import { localAPIRequestError } from '@/lib/api/local-request-guard';
import { projectCapturePreflight } from '@/lib/api/capture-preflight';
import { callOrchestrator, forwardError, orchestratorUrl, serviceUnavailable, UUID_RE } from '../../demos/_lib';

export const runtime = 'nodejs';

export async function GET(request: NextRequest): Promise<Response> {
  const localError = await localAPIRequestError(request.headers, request.method);
  if (localError !== undefined) return NextResponse.json({ error: localError }, { status: 403 });

  const jobId = request.nextUrl.searchParams.get('job_id');
  let targetUrl = `${orchestratorUrl()}/api/capture/preflight`;
  if (jobId !== null && jobId !== '') {
    if (!UUID_RE.test(jobId)) {
      return NextResponse.json({ error: 'job_id must be a valid UUID' }, { status: 400 });
    }
    targetUrl = `${targetUrl}?job_id=${encodeURIComponent(jobId)}`;
  }

  const res = await callOrchestrator(targetUrl, { cache: 'no-store' });
  if (res === null) return serviceUnavailable();
  if (!res.ok) return forwardError(res);

  const projected = projectCapturePreflight(await res.json().catch(() => null));
  if (projected === null) {
    return NextResponse.json({ error: 'invalid capture preflight response' }, { status: 502 });
  }
  return NextResponse.json(projected, { headers: { 'cache-control': 'no-store' } });
}
