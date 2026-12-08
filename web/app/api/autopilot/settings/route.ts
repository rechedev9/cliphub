import { NextResponse } from 'next/server';
import { orchestratorUrl, callOrchestrator, serviceUnavailable, forwardError } from '../../demos/_lib';

export const runtime = 'nodejs';

export async function GET(): Promise<Response> {
  const res = await callOrchestrator(`${orchestratorUrl()}/api/autopilot/settings`, {
    cache: 'no-store',
  });
  if (res === null) return serviceUnavailable();
  if (!res.ok) return forwardError(res);
  const body = await res.json();
  return NextResponse.json(body, { headers: { 'cache-control': 'no-store' } });
}

export async function PUT(request: Request): Promise<Response> {
  const raw: unknown = await request.json().catch(() => null);
  if (typeof raw !== 'object' || raw === null) {
    return NextResponse.json({ error: 'invalid autopilot settings JSON' }, { status: 400 });
  }
  const enabled = Reflect.get(raw, 'enabled');
  const scanInterval = Reflect.get(raw, 'scan_interval_minutes');
  const payload: Record<string, unknown> = {};
  if (typeof enabled === 'boolean') payload.enabled = enabled;
  if (typeof scanInterval === 'number') payload.scan_interval_minutes = scanInterval;

  const res = await callOrchestrator(`${orchestratorUrl()}/api/autopilot/settings`, {
    method: 'PUT',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(payload),
  });
  if (res === null) return serviceUnavailable();
  if (!res.ok) return forwardError(res);
  const body = await res.json();
  return NextResponse.json(body, { headers: { 'cache-control': 'no-store' } });
}
