import { NextResponse } from 'next/server';
import { orchestratorUrl, proxyStream, UUID_RE } from '../../../demos/_lib';

export const runtime = 'nodejs';

type Params = { params: Promise<{ videoId: string }> };

export async function GET(request: Request, { params }: Params): Promise<Response> {
  const { videoId } = await params;
  if (!UUID_RE.test(videoId)) return NextResponse.json({ error: 'invalid video id' }, { status: 400 });
  return proxyStream(`${orchestratorUrl()}/api/videos/compiled/${videoId}`, 'video/mp4', request);
}
