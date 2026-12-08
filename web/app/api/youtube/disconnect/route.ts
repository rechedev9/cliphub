import { NextResponse } from 'next/server';
import { callOrchestrator, forwardError, orchestratorUrl, serviceUnavailable } from '../../demos/_lib';

export const runtime = 'nodejs';

export async function POST(): Promise<Response> {
  const response = await callOrchestrator(`${orchestratorUrl()}/api/youtube/disconnect`, {
    method: 'POST',
  });
  if (response === null) return serviceUnavailable();
  if (!response.ok) return forwardError(response);
  const body: unknown = await response.json();
  return NextResponse.json(body, { headers: { 'cache-control': 'no-store' } });
}
