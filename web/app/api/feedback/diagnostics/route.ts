import { NextResponse } from 'next/server';
import { orchestratorUrl, callOrchestrator, forwardError, serviceUnavailable } from '../../demos/_lib';

export const runtime = 'nodejs';

export async function GET(request: Request): Promise<Response> {
  const response = await callOrchestrator(`${orchestratorUrl()}/api/feedback/diagnostics`, {
    cache: 'no-store',
    signal: request.signal,
  });
  if (response === null) return serviceUnavailable();
  if (!response.ok) return forwardError(response);
  const body: unknown = await response.json();
  return NextResponse.json(body);
}
