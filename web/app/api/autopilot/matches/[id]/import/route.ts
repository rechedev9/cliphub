import { NextResponse } from 'next/server';
import { orchestratorUrl, callOrchestrator, serviceUnavailable, forwardError, UUID_RE } from '../../../../demos/_lib';

export const runtime = 'nodejs';

export async function POST(request: Request, context: { params: Promise<{ id: string }> }): Promise<Response> {
  const { id } = await context.params;
  if (!UUID_RE.test(id)) {
    return NextResponse.json({ error: 'invalid autopilot match id' }, { status: 400 });
  }
  const raw: unknown = await request.json().catch(() => null);
  const payload: Record<string, string> = {};
  if (typeof raw === 'object' && raw !== null) {
    for (const key of ['username', 'password', 'guard', 'demo_path']) {
      const value = Reflect.get(raw, key);
      if (typeof value === 'string' && value !== '') payload[key] = value;
    }
  }
  const res = await callOrchestrator(`${orchestratorUrl()}/api/autopilot/matches/${id}/import`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(payload),
  });
  if (res === null) return serviceUnavailable();
  if (!res.ok) {
    if (res.status === 409) {
      const text = await res.text().catch(() => '');
      let parsed: unknown;
      try {
        parsed = JSON.parse(text);
      } catch {
        parsed = undefined;
      }
      if (typeof parsed === 'object' && parsed !== null) {
        const code = Reflect.get(parsed, 'code');
        const error = Reflect.get(parsed, 'error');
        const roomUrl = Reflect.get(parsed, 'room_url');
        if (typeof error === 'string') {
          const out: Record<string, string> = { error };
          if (typeof code === 'string') out.code = code;
          if (typeof roomUrl === 'string' && roomUrl !== '') out.room_url = roomUrl;
          return NextResponse.json(out, { status: 409, headers: { 'cache-control': 'no-store' } });
        }
      }
      return NextResponse.json({ error: text || 'conflict' }, { status: 409 });
    }
    return forwardError(res);
  }
  const body = await res.json();
  return NextResponse.json(body, { status: res.status, headers: { 'cache-control': 'no-store' } });
}
