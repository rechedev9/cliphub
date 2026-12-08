import { NextResponse } from 'next/server';
import { orchestratorUrl, callOrchestrator, forwardError, serviceUnavailable } from '../../../demos/_lib';

export const runtime = 'nodejs';

export async function GET(request: Request): Promise<Response> {
  const incoming = new URL(request.url).searchParams;
  const query = new URLSearchParams();
  for (const key of ['base', 'q', 'page', 'limit']) {
    const value = incoming.get(key);
    if (value !== null && value !== '') query.set(key, value);
  }
  const suffix = query.size > 0 ? `?${query.toString()}` : '';
  const response = await callOrchestrator(`${orchestratorUrl()}/api/full-demo/hud-themes/gallery${suffix}`, {
    cache: 'no-store',
    signal: request.signal,
  });
  if (response === null) return serviceUnavailable();
  if (!response.ok) return forwardError(response);
  const body: unknown = await response.json();
  return NextResponse.json(body);
}
