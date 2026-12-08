import { NextResponse } from 'next/server';
import { orchestratorUrl, callOrchestrator, serviceUnavailable, forwardError, UUID_RE } from '../../../../demos/_lib';

export const runtime = 'nodejs';

export async function POST(_request: Request, context: { params: Promise<{ id: string }> }): Promise<Response> {
  const { id } = await context.params;
  if (!UUID_RE.test(id)) {
    return NextResponse.json({ error: 'invalid autopilot match id' }, { status: 400 });
  }
  const res = await callOrchestrator(`${orchestratorUrl()}/api/autopilot/matches/${id}/dismiss`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: '{}',
  });
  if (res === null) return serviceUnavailable();
  if (!res.ok) return forwardError(res);
  const body = await res.json();
  return NextResponse.json(body, { headers: { 'cache-control': 'no-store' } });
}
