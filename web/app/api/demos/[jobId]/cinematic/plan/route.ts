import { NextResponse } from 'next/server';
import { jobUrl, forwardError, callOrchestrator, serviceUnavailable } from '../../../_lib';

export const runtime = 'nodejs';

const ACCEPTED = new Map([
  ['round', /^[1-9]\d{0,2}$/],
  ['song_id', /^[a-z0-9][a-z0-9-]{0,127}$/],
  ['intensity', /^(?:suave|media|fuerte)$/],
  ['cards', /^(?:true|false)$/],
  ['counter', /^(?:true|false)$/],
]);

export async function GET(request: Request, { params }: { params: Promise<{ jobId: string }> }): Promise<Response> {
  const { jobId } = await params;
  const incoming = new URL(request.url).searchParams;
  const query = new URLSearchParams();
  for (const [key, pattern] of ACCEPTED) {
    const value = incoming.get(key);
    if (value === null) continue;
    if (!pattern.test(value)) return NextResponse.json({ error: `invalid ${key}` }, { status: 400 });
    query.set(key, value);
  }
  const url = jobUrl(jobId, `/cinematic/plan?${query.toString()}`);
  if (!url) return NextResponse.json({ error: 'invalid job id' }, { status: 400 });

  const res = await callOrchestrator(url, { cache: 'no-store' });
  if (res === null) return serviceUnavailable();
  if (!res.ok) return forwardError(res);

  const body: unknown = await res.json();
  return NextResponse.json(body, { headers: { 'cache-control': 'no-store' } });
}
