import { NextResponse } from 'next/server';
import { readBoundedText } from '@/lib/api/bounded-request-body';
import { callOrchestrator, forwardError, orchestratorUrl, serviceUnavailable } from '../../demos/_lib';

export const runtime = 'nodejs';

const FILTER_PARAMS = ['job_id', 'variant', 'revision', 'segment_id', 'status'] as const;

export async function GET(request: Request): Promise<Response> {
  const incomingUrl = new URL(request.url);
  const query = new URLSearchParams();
  for (const key of FILTER_PARAMS) {
    const val = incomingUrl.searchParams.get(key);
    if (val !== null && val !== '') query.set(key, val);
  }
  const suffix = query.size > 0 ? `?${query.toString()}` : '';
  const response = await callOrchestrator(`${orchestratorUrl()}/api/videos/publications${suffix}`, {
    cache: 'no-store',
    signal: request.signal,
  });
  if (response === null) return serviceUnavailable();
  if (!response.ok) return forwardError(response);
  const body: unknown = await response.json();
  return NextResponse.json(body, { headers: { 'cache-control': 'no-store' } });
}

export async function POST(request: Request): Promise<Response> {
  const incoming = await readBoundedText(request);
  if (!incoming.ok) return NextResponse.json({ error: incoming.error }, { status: incoming.status });
  const response = await callOrchestrator(`${orchestratorUrl()}/api/videos/publications`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: incoming.text,
  });
  if (response === null) return serviceUnavailable();
  if (!response.ok) return forwardError(response);
  const body: unknown = await response.json();
  return NextResponse.json(body, { headers: { 'cache-control': 'no-store' } });
}
