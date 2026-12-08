import { NextResponse } from 'next/server.js';
import { localAPIRequestError } from '../../../lib/api/local-request-guard.ts';
import { currentEdition } from '../../../lib/edition-routes.ts';
import { callOrchestrator, forwardError, orchestratorUrl, serviceUnavailable } from '../demos/_lib.ts';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(request: Request): Promise<Response> {
  if (currentEdition() !== 'desktop') {
    return NextResponse.json({ error: 'not available in this edition' }, { status: 404 });
  }
  const localError = await localAPIRequestError(request.headers, request.method);
  if (localError !== undefined) {
    return NextResponse.json({ error: localError }, { status: 403 });
  }
  const upstream = await callOrchestrator(`${orchestratorUrl()}/api/events`, {
    headers: { Accept: 'text/event-stream' },
    cache: 'no-store',
    signal: request.signal,
  });
  if (upstream === null) return serviceUnavailable();
  if (!upstream.ok) return forwardError(upstream);
  if (upstream.body === null) {
    return NextResponse.json({ error: 'upstream event stream missing body' }, { status: 502 });
  }
  return new Response(upstream.body, {
    status: 200,
    headers: {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no',
    },
  });
}
