import { NextResponse } from 'next/server';
import { parseControlJSONObject, readBoundedText } from '@/lib/api/bounded-request-body';
import { localAPIRequestError } from '@/lib/api/local-request-guard';
import { UUID_RE, callOrchestrator, forwardError, orchestratorUrl, serviceUnavailable } from '../_lib';

export const runtime = 'nodejs';

const MAX_URL_LENGTH = 4096;
const STEAM_ID_RE = /^[0-9]{1,20}$/;

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

export async function POST(request: Request): Promise<Response> {
  const localError = await localAPIRequestError(request.headers, request.method);
  if (localError !== undefined) return NextResponse.json({ error: localError }, { status: 403 });

  const body = await readBoundedText(request, 16 * 1024);
  if (!body.ok) return NextResponse.json({ error: body.error }, { status: body.status });

  const parsed = parseControlJSONObject(body.text, ['url', 'target_steamid', 'series_id']);
  if (!parsed.ok) return NextResponse.json({ error: parsed.error }, { status: 400 });

  const rawUrl = parsed.value.url;
  if (typeof rawUrl !== 'string' || rawUrl.trim() === '' || rawUrl.trim().length > MAX_URL_LENGTH) {
    return NextResponse.json({ error: 'url is required' }, { status: 400 });
  }
  const trimmedUrl = rawUrl.trim();
  if (/[\x00-\x20\x7f]/.test(trimmedUrl)) {
    return NextResponse.json({ error: 'url contains invalid characters' }, { status: 400 });
  }
  let parsedUrl: URL;
  try {
    parsedUrl = new URL(trimmedUrl);
  } catch {
    return NextResponse.json({ error: 'url is invalid' }, { status: 400 });
  }
  if (parsedUrl.protocol !== 'https:' || parsedUrl.hostname === '') {
    return NextResponse.json({ error: 'url must use HTTPS' }, { status: 400 });
  }

  const upstreamPayload: Record<string, string> = { url: trimmedUrl };
  const targetSteamId = parsed.value.target_steamid;
  if (targetSteamId !== undefined) {
    if (typeof targetSteamId !== 'string' || !STEAM_ID_RE.test(targetSteamId.trim())) {
      return NextResponse.json({ error: 'target_steamid is invalid' }, { status: 400 });
    }
    upstreamPayload.target_steamid = targetSteamId.trim();
  }
  const seriesId = parsed.value.series_id;
  if (seriesId !== undefined) {
    if (typeof seriesId !== 'string' || !UUID_RE.test(seriesId.trim())) {
      return NextResponse.json({ error: 'series_id is invalid' }, { status: 400 });
    }
    upstreamPayload.series_id = seriesId.trim();
  }

  const res = await callOrchestrator(`${orchestratorUrl()}/api/demos/import-url`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(upstreamPayload),
  });
  if (res === null) return serviceUnavailable();
  if (!res.ok) return forwardError(res);

  const responseBody: unknown = await res.json();
  if (!isRecord(responseBody)) {
    return NextResponse.json({ error: 'upstream error' }, { status: 502 });
  }
  const id = typeof responseBody.id === 'string' ? responseBody.id : '';
  const status = typeof responseBody.status === 'string' ? responseBody.status : '';
  const fileName = typeof responseBody.file_name === 'string' ? responseBody.file_name : '';
  if (id === '' || status === '') {
    return NextResponse.json({ error: 'upstream error' }, { status: 502 });
  }
  return NextResponse.json({ id, status, file_name: fileName }, { status: 201 });
}
