import { NextResponse } from 'next/server.js';
import { currentEdition } from '../../../../../../lib/edition-routes.ts';
import { localAPIRequestError } from '../../../../../../lib/api/local-request-guard.ts';
import { callOrchestrator, forwardError, orchestratorUrl, serviceUnavailable } from '../../../../demos/_lib.ts';
import { FACEIT_PLAYER_ID_RE } from '../../../_lib.ts';

export const runtime = 'nodejs';

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function stringField(record: Record<string, unknown>, key: string): string | undefined {
  const value = record[key];
  return typeof value === 'string' && value !== '' ? value : undefined;
}

export async function POST(
  request: Request,
  context: { params: Promise<{ roomId: string }> },
): Promise<Response> {
  if (currentEdition() !== 'desktop') {
    return NextResponse.json({ error: 'not available in this edition' }, { status: 404 });
  }
  const localError = await localAPIRequestError(request.headers, request.method);
  if (localError !== undefined) {
    return NextResponse.json({ error: localError }, { status: 403 });
  }
  const { roomId } = await context.params;
  if (!FACEIT_PLAYER_ID_RE.test(roomId)) {
    return NextResponse.json({ error: 'FACEIT match id is invalid' }, { status: 400 });
  }
  const res = await callOrchestrator(`${orchestratorUrl()}/api/faceit/matches/${encodeURIComponent(roomId)}/import`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: '{}',
  });
  if (res === null) return serviceUnavailable();
  if (!res.ok) return forwardError(res);
  const body: unknown = await res.json();
  if (!isRecord(body)) {
    return NextResponse.json({ error: 'upstream error' }, { status: 502 });
  }
  const id = stringField(body, 'id') ?? stringField(body, 'job_id');
  const status = stringField(body, 'status');
  if (id === undefined || status === undefined) {
    return NextResponse.json({ error: 'upstream error' }, { status: 502 });
  }
  return NextResponse.json({ id, status }, { status: 201, headers: { 'cache-control': 'no-store' } });
}
