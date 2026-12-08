import { NextResponse } from 'next/server';
import { jobUrl, callOrchestrator, forwardError, serviceUnavailable } from '../../../_lib';

export const runtime = 'nodejs';

const TEMPLATE_RE = /^[a-z][a-z0-9-]{0,31}$/;
const SIZES = new Set(['portrait', 'social-4x5', 'square']);

export async function GET(request: Request, { params }: { params: Promise<{ jobId: string }> }): Promise<Response> {
  const { jobId } = await params;
  const incoming = new URL(request.url).searchParams;
  const template = incoming.get('template') || 'resumen';
  if (!TEMPLATE_RE.test(template)) {
    return NextResponse.json({ error: 'Plantilla de carta inválida.' }, { status: 400 });
  }
  const size = incoming.get('size') || 'portrait';
  if (!SIZES.has(size)) {
    return NextResponse.json({ error: 'Tamaño de tarjeta inválido.' }, { status: 400 });
  }
  const language = incoming.get('language') === 'en' ? '&language=en' : '';
  const url = jobUrl(jobId, `/player-card/png?template=${template}&size=${size}${language}`);
  if (!url) return NextResponse.json({ error: 'invalid job id' }, { status: 400 });
  const response = await callOrchestrator(url, { signal: request.signal });
  if (response === null) return serviceUnavailable();
  if (!response.ok) return forwardError(response);
  const headers = new Headers({
    'Content-Type': 'image/png',
    'Cache-Control': 'private, no-store',
    'X-Content-Type-Options': 'nosniff',
  });
  const disposition = response.headers.get('content-disposition');
  if (disposition !== null) headers.set('Content-Disposition', disposition);
  return new Response(response.body, { status: response.status, headers });
}
