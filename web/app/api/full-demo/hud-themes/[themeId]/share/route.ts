import { NextResponse } from 'next/server';
import { readBoundedText } from '@/lib/api/bounded-request-body';
import { orchestratorUrl, callOrchestrator, forwardError, serviceUnavailable, UUID_RE } from '../../../../demos/_lib';

export const runtime = 'nodejs';
type Context = { params: Promise<{ themeId: string }> };

export async function POST(request: Request, context: Context): Promise<Response> {
  const { themeId } = await context.params;
  if (!UUID_RE.test(themeId)) return NextResponse.json({ error: 'Tema de HUD inválido.' }, { status: 400 });
  const incoming = await readBoundedText(request);
  if (!incoming.ok) return NextResponse.json({ error: incoming.error }, { status: incoming.status });
  const url = `${orchestratorUrl()}/api/full-demo/hud-themes/${themeId.toLowerCase()}/share`;
  const response = await callOrchestrator(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: incoming.text === '' ? '{}' : incoming.text,
  });
  if (response === null) return serviceUnavailable();
  if (!response.ok) return forwardError(response);
  const body: unknown = await response.json();
  return NextResponse.json(body, { status: response.status });
}
