import { NextResponse } from 'next/server';
import { jobUrl, forwardError, callOrchestrator, serviceUnavailable } from '../../_lib';

export const runtime = 'nodejs';

const NUMBER_RE = /^\d+(?:\.\d+)?$/;

export async function GET(request: Request, { params }: { params: Promise<{ jobId: string }> }): Promise<Response> {
  const { jobId } = await params;
  const incoming = new URL(request.url).searchParams;
  const query = new URLSearchParams();
  const candidates = incoming.getAll('candidate_id');
  if (candidates.length > 200 || candidates.some((id) => !/^seg--?\d{1,6}$/.test(id))) {
    return NextResponse.json({ error: 'invalid candidate_id' }, { status: 400 });
  }
  for (const id of candidates) query.append('candidate_id', id);
  for (const key of ['min_score', 'limit']) {
    const value = incoming.get(key);
    if (value === null) continue;
    if (!NUMBER_RE.test(value)) return NextResponse.json({ error: `invalid ${key}` }, { status: 400 });
    query.set(key, value);
  }
  const suffix = query.size > 0 ? `/shorts-batch?${query.toString()}` : '/shorts-batch';
  const url = jobUrl(jobId, suffix);
  if (!url) return NextResponse.json({ error: 'invalid job id' }, { status: 400 });

  const res = await callOrchestrator(url, { cache: 'no-store' });
  if (res === null) return serviceUnavailable();
  if (!res.ok) return forwardError(res);

  const body: unknown = await res.json();
  return NextResponse.json(body, { headers: { 'cache-control': 'no-store' } });
}
