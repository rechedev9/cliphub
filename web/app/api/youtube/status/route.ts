import { NextResponse } from 'next/server';
import { callOrchestrator, forwardError, orchestratorUrl, serviceUnavailable } from '../../demos/_lib';

export const runtime = 'nodejs';

export async function GET(request: Request): Promise<Response> {
  const response = await callOrchestrator(`${orchestratorUrl()}/api/youtube/status`, {
    cache: 'no-store',
    signal: request.signal,
  });
  if (response === null) return serviceUnavailable();
  if (!response.ok) return forwardError(response);
  const body: unknown = await response.json();
  return NextResponse.json(body, { headers: { 'cache-control': 'no-store' } });
}
