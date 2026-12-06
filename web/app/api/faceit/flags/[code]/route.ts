import { orchestratorUrl, callOrchestrator, serviceUnavailable } from '../../../demos/_lib.ts';

export const runtime = 'nodejs';

export async function GET(
  _request: Request,
  context: { params: Promise<{ code: string }> },
): Promise<Response> {
  const { code } = await context.params;
  const normalized = code.trim().toLowerCase();
  if (!/^[a-z]{2}$/.test(normalized)) {
    return new Response(null, { status: 404 });
  }
  const res = await callOrchestrator(`${orchestratorUrl()}/api/faceit/flags/${normalized}`);
  if (res === null) return serviceUnavailable();
  if (!res.ok) {
    return new Response(null, { status: 204, headers: { 'cache-control': 'no-store' } });
  }
  const contentType = res.headers.get('content-type') ?? '';
  if (contentType !== '' && !contentType.toLowerCase().startsWith('image/svg+xml')) {
    return new Response(null, { status: 502 });
  }
  const body = await res.arrayBuffer();
  if (body.byteLength === 0) {
    return new Response(null, { status: 204, headers: { 'cache-control': 'no-store' } });
  }
  return new Response(body, {
    status: 200,
    headers: {
      'content-type': 'image/svg+xml',
      'x-content-type-options': 'nosniff',
      'content-security-policy': "default-src 'none'; style-src 'unsafe-inline'; sandbox",
      'cache-control': 'public, max-age=86400',
    },
  });
}
