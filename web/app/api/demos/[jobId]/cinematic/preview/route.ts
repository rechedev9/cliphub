import { NextResponse } from 'next/server';
import { jobUrl, proxyStream } from '../../../_lib';

export const runtime = 'nodejs';

export async function GET(request: Request, { params }: { params: Promise<{ jobId: string }> }): Promise<Response> {
  const { jobId } = await params;
  const url = jobUrl(jobId, '/cinematic/preview');
  if (!url) return NextResponse.json({ error: 'invalid job id' }, { status: 400 });
  return proxyStream(url, 'video/mp4', request);
}
