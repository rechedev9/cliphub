import { NextResponse } from 'next/server';
import { orchestratorUrl, callOrchestrator, serviceUnavailable, forwardError } from '../../demos/_lib';

export const runtime = 'nodejs';

export async function POST(): Promise<Response> {
  const res = await callOrchestrator(`${orchestratorUrl()}/api/autopilot/scan`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: '{}',
  });
  if (res === null) return serviceUnavailable();
  if (!res.ok) return forwardError(res);
  const body = await res.json();
  return NextResponse.json(body, { headers: { 'cache-control': 'no-store' } });
}
