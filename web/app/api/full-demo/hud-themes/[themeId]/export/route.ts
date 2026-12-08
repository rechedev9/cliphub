import { NextResponse } from 'next/server';
import { orchestratorUrl, callOrchestrator, forwardError, serviceUnavailable, UUID_RE } from '../../../../demos/_lib';

export const runtime = 'nodejs';
type Context = { params: Promise<{ themeId: string }> };

export async function GET(request: Request, context: Context): Promise<Response> {
  const { themeId } = await context.params;
  if (!UUID_RE.test(themeId)) return NextResponse.json({ error: 'Tema de HUD inválido.' }, { status: 400 });
  const url = `${orchestratorUrl()}/api/full-demo/hud-themes/${themeId.toLowerCase()}/export`;
  const response = await callOrchestrator(url, { cache: 'no-store', signal: request.signal });
  if (response === null) return serviceUnavailable();
  if (!response.ok) return forwardError(response);
  const text = await response.text();
  const headers: Record<string, string> = {
    'content-type': 'application/json',
    'cache-control': 'no-store',
  };
  const disposition = response.headers.get('content-disposition');
  if (disposition) headers['content-disposition'] = disposition;
  return new Response(text, { status: 200, headers });
}
