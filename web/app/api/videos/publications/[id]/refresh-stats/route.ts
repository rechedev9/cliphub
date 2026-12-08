import { NextResponse } from 'next/server';
import { UUID_RE, callOrchestrator, forwardError, orchestratorUrl, serviceUnavailable } from '../../../../demos/_lib';

export const runtime = 'nodejs';

export async function POST(
  _request: Request,
  { params }: { params: Promise<{ id: string }> },
): Promise<Response> {
  const { id } = await params;
  if (!UUID_RE.test(id)) return NextResponse.json({ error: 'invalid publication id' }, { status: 400 });
  const response = await callOrchestrator(
    `${orchestratorUrl()}/api/videos/publications/${encodeURIComponent(id)}/refresh-stats`,
    { method: 'POST' },
  );
  if (response === null) return serviceUnavailable();
  if (!response.ok) return forwardError(response);
  const body: unknown = await response.json();
  return NextResponse.json(body, { headers: { 'cache-control': 'no-store' } });
}
