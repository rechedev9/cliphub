import { NextResponse } from 'next/server';
import { streamJobUrl, mutationHeaders, forwardError, callOrchestrator, serviceUnavailable } from '../../_lib';

export const runtime = 'nodejs';

export async function POST(_request: Request, { params }: { params: Promise<{ jobId: string }> }): Promise<Response> {
  const { jobId } = await params;
  const url = streamJobUrl(jobId, '/cancel');
  if (!url) return NextResponse.json({ error: 'Identificador de vídeo no válido.' }, { status: 400 });

  const res = await callOrchestrator(url, { method: 'POST', headers: mutationHeaders() });
  if (res === null) return serviceUnavailable();
  if (!res.ok) return forwardError(res);
  const body: unknown = await res.json();
  const cancelled = typeof body === 'object' && body !== null && Reflect.get(body, 'cancelled') === true;
  return NextResponse.json({ cancelled });
}
