import { NextResponse } from 'next/server';
import { orchestratorUrl, callOrchestrator, serviceUnavailable, forwardError } from '../../demos/_lib';

export const runtime = 'nodejs';

export async function GET(request: Request): Promise<Response> {
  const url = new URL(request.url);
  const query = new URLSearchParams();
  const status = url.searchParams.get('status');
  const limit = url.searchParams.get('limit');
  if (status) query.set('status', status);
  if (limit) query.set('limit', limit);
  const suffix = query.size > 0 ? `?${query.toString()}` : '';

  const res = await callOrchestrator(`${orchestratorUrl()}/api/autopilot/matches${suffix}`, {
    cache: 'no-store',
  });
  if (res === null) return serviceUnavailable();
  if (!res.ok) return forwardError(res);
  const body = await res.json();
  return NextResponse.json(body, { headers: { 'cache-control': 'no-store' } });
}
