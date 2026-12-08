// Node-resolvable specifiers (explicit extension, no "@/" alias) so the
// colocated node:test suite can import this module directly, exactly as
// proxy.ts does. Webpack resolves both forms identically.
import { NextResponse } from 'next/server.js';
import { SERVICE_UNAVAILABLE_CODE, NOT_CONFIGURED_CODE } from '../../../lib/api/types.ts';
import { DEMO_COOKIE, DEMO_UPSTREAM_HEADER, demoHome } from '../../../lib/clipmind/demo.ts';
import { ACCESS_COOKIE, ACCESS_HEADER, accessExpiry, clipMindUrl } from '../../../lib/clipmind/session.ts';
import { currentEdition } from '../../../lib/edition-routes.ts';

/** Server-side orchestrator base; local-first default. */
export function orchestratorUrl(): string {
  // The web edition talks to the ClipMind server; the routes and shapes are the orchestrator's.
  if (currentEdition() === 'web') return clipMindUrl();
  return process.env.ORCHESTRATOR_URL ?? 'http://127.0.0.1:8080';
}

/** Who the upstream call is for: Studio's per-launch token, or the signed-in person's access token. */
async function upstreamAuthHeaders(): Promise<Record<string, string>> {
  if (currentEdition() !== 'web') return mutationHeaders();
  const { cookies, headers } = await import('next/headers');
  const incoming = await headers();
  const jar = await cookies();
  const client = clientAddress(incoming.get('x-forwarded-for'));
  const origin: Record<string, string> = client === undefined ? {} : { 'X-Forwarded-For': client };
  const access = incoming.get(ACCESS_HEADER) ?? liveAccessCookie(jar.get(ACCESS_COOKIE)?.value);
  if (access) return { ...origin, Authorization: `Bearer ${access}` };
  // Only the cookie /demo sets counts, never a header; the server only lets the demo read.
  const demo = demoHome() !== undefined && jar.get(DEMO_COOKIE)?.value === '1';
  return demo ? { ...origin, [DEMO_UPSTREAM_HEADER]: '1' } : origin;
}

/** The visitor's address as the edge proxy recorded it, so the server limits each visitor, not this server. */
export function clientAddress(forwardedFor: string | null): string | undefined {
  const first = forwardedFor?.split(',')[0]?.trim() ?? '';
  return /^[0-9a-fA-F.:]{2,45}$/.test(first) ? first : undefined;
}

/**
 * Upload routes skip the proxy, so nothing refreshed their sign-in: they use the
 * access cookie while it lives and never rotate the refresh token themselves.
 */
function liveAccessCookie(token: string | undefined): string | undefined {
  return token !== undefined && accessExpiry(token) > Date.now() ? token : undefined;
}

/**
 * Calls the orchestrator, returning null when fetch throws so a route can return
 * a clear 503 instead of a bare 500 that the UI would misread as a bad demo.
 * fetch throws only before an HTTP response exists: the orchestrator being down
 * (connection refused / DNS / socket reset) is the common case, but a malformed
 * ORCHESTRATOR_URL or an aborted request lands here too, and all are reported as
 * "service unavailable". The thrown error is logged server-side first so the
 * real cause (ECONNREFUSED, a URL typo) is not lost, since the client only sees
 * the generic 503. Authenticated requests never follow redirects: an upstream
 * redirect is converted to a generic 502 before it can receive or retain the
 * orchestrator token. Other non-2xx responses come back for forwardError to
 * translate. Never logs demo bytes (only url+method).
 */
export async function callOrchestrator(url: string, init?: RequestInit): Promise<Response | null> {
  // Carry the required per-session orchestrator token on every call, reads
  // included. Desktop and standalone launchers keep it server-side; when the
  // environment is misconfigured, the loopback orchestrator fails closed.
  const headers = { ...(await upstreamAuthHeaders()), ...((init?.headers as Record<string, string> | undefined) ?? {}) };
  try {
    const response = await fetch(url, { ...init, headers, redirect: 'manual' });
    return rejectUpstreamRedirect(response, init?.method);
  } catch (err) {
    console.error(`orchestrator unreachable: ${init?.method ?? 'GET'} ${url}`, err);
    return null;
  }
}

export const UPLOAD_BODY_LIMIT_EXCEEDED = 'upload_body_limit_exceeded' as const;

export interface StreamingUploadInit {
  method: 'POST' | 'PUT';
  headers: Record<string, string>;
  body: ReadableStream<Uint8Array>;
  duplex: 'half';
}

/**
 * Streams an upload to the orchestrator without materializing multipart data.
 * The caller-owned byte counter distinguishes an intentional size abort from
 * an unreachable orchestrator without logging the hostile body as an outage.
 */
export async function callOrchestratorStreamingUpload(
  url: string,
  init: StreamingUploadInit,
  bodyLimitExceeded: () => boolean,
): Promise<Response | null | typeof UPLOAD_BODY_LIMIT_EXCEEDED> {
  const headers = { ...(await upstreamAuthHeaders()), ...init.headers };
  try {
    const response = await fetch(url, { ...init, headers, redirect: 'manual' });
    return rejectUpstreamRedirect(response, init.method);
  } catch (err) {
    if (bodyLimitExceeded()) return UPLOAD_BODY_LIMIT_EXCEEDED;
    console.error(`orchestrator unreachable: POST ${url}`, err);
    return null;
  }
}

function rejectUpstreamRedirect(response: Response, method: string | undefined): Response {
  // A conditional poll's 304 has no redirect target and must reach the cache handler.
  if (response.status === 304) return response;
  if (response.status < 300 || response.status >= 400) return response;
  // Do not expose Location: it could contain an attacker-controlled URL or a
  // signed upstream location. The token-bearing fetch has already stopped.
  console.error(`orchestrator redirect rejected: ${method ?? 'GET'} (${response.status})`);
  return new Response(null, { status: 502 });
}

/** 503 for when the local analysis service (orchestrator) is unreachable. */
export function serviceUnavailable(): Response {
  return NextResponse.json(
    { error: 'analysis service unavailable', code: SERVICE_UNAVAILABLE_CODE },
    { status: 503 },
  );
}

export const UUID_RE = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

/** Query param the orchestrator filters jobs by for a bulk series listing. */
const SERIES_ID_PARAM = 'series_id';

/**
 * Builds the upstream job URL for a validated UUID jobId, returning null when
 * the id is not a UUID. Defence in depth against path injection into upstream.
 */
export function jobUrl(jobId: string, suffix = ''): string | null {
  return UUID_RE.test(jobId) ? `${orchestratorUrl()}/api/jobs/${jobId}${suffix}` : null;
}

/**
 * Builds the upstream jobs-list URL filtered by a validated series UUID,
 * returning null when the id is not a UUID. Reuses jobUrl's UUID guard so the
 * proxy never forwards an unvalidated series id into the upstream query.
 */
export function seriesJobsUrl(seriesId: string): string | null {
  return UUID_RE.test(seriesId) ? `${orchestratorUrl()}/api/jobs?${SERIES_ID_PARAM}=${seriesId}` : null;
}

/** How many recent jobs the Partidas index requests; the orchestrator caps it at 100. */
const JOBS_LIST_LIMIT = 100;

/** Builds the upstream recent-jobs listing URL (most recent first, capped). */
export function jobsListUrl(): string {
  return `${orchestratorUrl()}/api/jobs?limit=${JOBS_LIST_LIMIT}`;
}

/** Forwards a list poll's validator so the orchestrator can answer 304. */
export function ifNoneMatchInit(request: Request): RequestInit | undefined {
  const value = request.headers.get('If-None-Match');
  return value ? { headers: { 'If-None-Match': value } } : undefined;
}

const LIST_CACHE_CONTROL = 'private, no-cache';

/** Mirrors an upstream 304 so the browser keeps its last list body. */
export function notModifiedFromUpstream(res: Response): Response | null {
  if (res.status !== 304) return null;
  const headers = new Headers({ 'Cache-Control': LIST_CACHE_CONTROL });
  const etag = res.headers.get('ETag');
  if (etag) headers.set('ETag', etag);
  return new Response(null, { status: 304, headers });
}

/** Copies the orchestrator list ETag onto a rewritten 200 body. */
export function listCacheHeaders(upstream: Response): Headers {
  const headers = new Headers({ 'Cache-Control': LIST_CACHE_CONTROL });
  const etag = upstream.headers.get('ETag');
  if (etag) headers.set('ETag', etag);
  return headers;
}

/** Auth headers: the required orchestrator session token, server-side only. */
export function mutationHeaders(): Record<string, string> {
  const token = process.env.ORCHESTRATOR_TOKEN;
  return token ? { 'X-ClipHub-Token': token } : {};
}

/**
 * Forwards a non-2xx orchestrator response as a normalized { error: string,
 * code?: string } JSON object plus its status. For 4xx it extracts the upstream `error` string
 * when present, otherwise wraps the raw text (or a generic message). The proxy
 * never forwards an arbitrary upstream JSON object verbatim, so the upstream's
 * body shape cannot leak through this layer. 5xx is a generic error so upstream
 * internals never leak to the client, except a 503: the orchestrator answers
 * 503 with its own `code` (`faceit_not_configured`, `not_configured`, ...) for
 * a feature that is not set up, which the UI must not confuse with the
 * proxy's `service_unavailable` (orchestrator unreachable). Never logs demo bytes.
 */
export async function forwardError(res: Response): Promise<Response> {
  if (res.status >= 500 && res.status !== 503) {
    return NextResponse.json({ error: 'upstream error' }, { status: res.status });
  }
  const text = await res.text().catch(() => '');
  let body: unknown;
  try {
    body = JSON.parse(text);
  } catch {
    body = undefined; // not JSON; fall through to a wrapped text error
  }
  if (body && typeof body === 'object' && 'error' in body && typeof body.error === 'string') {
    const error = body.error;
    const code = 'code' in body && typeof body.code === 'string' ? body.code : undefined;
    if (res.status === 503 && code === SERVICE_UNAVAILABLE_CODE) {
      // Reserved for this proxy; an upstream claiming it would masquerade as downtime.
      return NextResponse.json({ error, code: NOT_CONFIGURED_CODE }, { status: res.status });
    }
    return NextResponse.json(code === undefined ? { error } : { error, code }, { status: res.status });
  }
  if (res.status === 503) {
    return NextResponse.json({ error: 'upstream error', code: NOT_CONFIGURED_CODE }, { status: res.status });
  }
  return NextResponse.json({ error: text || `upstream error (${res.status})` }, { status: res.status });
}

/**
 * Fallback Cache-Control when the orchestrator does not send one. Current
 * artifact URLs emit Last-Modified plus either must-revalidate (current
 * pointer) or immutable (revision URL); those headers are copied through.
 * no-store remains the fallback for an upstream that still omits a policy.
 */
const NO_STORE_CACHE_CONTROL = 'no-store';

const STREAM_REQUEST_HEADERS = ['range', 'if-modified-since', 'if-none-match', 'if-range'] as const;
const STREAM_RESPONSE_HEADERS = ['content-length', 'content-range', 'accept-ranges', 'last-modified', 'etag', 'content-disposition'] as const;

/**
 * Cache-Control for a proxied binary whose durable key can never be rewritten,
 * so the bytes behind a given URL are fixed for the life of that URL. `private`
 * keeps it out of any shared cache, and `immutable` stops the browser
 * revalidating on a reload it cannot validate anyway. Only for keys that are
 * written once under a freshly minted id — the stream job's source video is the
 * one such artifact today (`streamclips.SourceKey` under a per-acquisition
 * UUID, never overwritten). Range requests are still served from the cache,
 * which is what the stream editor's three media pipelines (shared decoder,
 * preview audio, per-row thumbnails) hammer on every scrub.
 */
export const IMMUTABLE_CACHE_CONTROL = 'private, max-age=31536000, immutable';

/**
 * Streams a binary artifact (reel mp4 / cover jpg / song audio) from the
 * orchestrator, preserving content-type and length when present. Forwards the
 * client's Range and cache validators and mirrors the upstream status
 * (200/206/304) plus range and validator headers, because the browser
 * <video>/<audio> element needs range support to start playback and seek, and
 * covers/reels already served with Last-Modified should revalidate instead of
 * downloading again. Pass IMMUTABLE_CACHE_CONTROL only for a write-once key
 * (the stream source): that caller policy wins even if the orchestrator
 * answered must-revalidate, because GetStreamSource shares the generic
 * revalidate helper. Routes that omit a policy take upstream Cache-Control
 * when present (revision URLs stay immutable, current pointers
 * must-revalidate) and no-store otherwise. Applied on the 2xx/304 branches
 * alone so an error answered while the job is still working (a 404 for a
 * source that has not landed yet) is never pinned in the cache. Non-2xx
 * (except 304) is forwarded as a JSON error so the client can surface it.
 * Never logs bytes.
 */
export async function proxyStream(
  url: string,
  fallbackContentType: string,
  request?: Request,
  cacheControl: string = NO_STORE_CACHE_CONTROL,
): Promise<Response> {
  const forwarded: Record<string, string> = {};
  if (request) {
    for (const name of STREAM_REQUEST_HEADERS) {
      const value = request.headers.get(name);
      if (value) forwarded[name] = value;
    }
  }
  const res = await callOrchestrator(
    url,
    Object.keys(forwarded).length > 0 ? { headers: forwarded } : undefined,
  );
  if (res === null) return serviceUnavailable();
  if (res.status === 304) {
    return new Response(null, { status: 304, headers: streamCacheHeaders(res, cacheControl) });
  }
  if (!res.ok) return forwardError(res);
  const headers = streamCacheHeaders(res, cacheControl);
  headers['content-type'] = res.headers.get('content-type') ?? fallbackContentType;
  return new Response(res.body, { status: res.status, headers });
}

const GAME_ASSET_TYPES: ReadonlySet<string> = new Set(['image/png', 'image/svg+xml', 'image/webp']);
/** Keeps an icon opened on its own inert, on top of the orchestrator's sanitizing. */
const SVG_ASSET_POLICY = "default-src 'none'; style-src 'unsafe-inline'; sandbox";

/**
 * Proxies a CS2 art file (`internal/gameassets`: radar PNG, equipment icon SVG or PNG). Any other
 * content type is a 502, so a confused upstream cannot make Studio serve HTML from its origin.
 */
export async function proxyGameAsset(url: string, request?: Request): Promise<Response> {
  // A first read decodes the asset from the CS2 install; later reads come from the cache.
  // A bundled asset revalidates by its ETag, so the browser's validator goes upstream and a 304 comes back.
  const res = await callOrchestrator(url, { cache: 'no-store', ...(request === undefined ? undefined : ifNoneMatchInit(request)) });
  if (res === null) return serviceUnavailable();
  const notModified = notModifiedFromUpstream(res);
  if (notModified !== null) return notModified;
  if (!res.ok) return forwardError(res);
  const contentType = res.headers.get('content-type') ?? '';
  if (!GAME_ASSET_TYPES.has(contentType)) return NextResponse.json({ error: 'upstream error' }, { status: 502 });
  const headers: Record<string, string> = {
    'content-type': contentType,
    'x-content-type-options': 'nosniff',
    'cache-control': res.headers.get('cache-control') ?? 'private, max-age=3600',
  };
  const etag = res.headers.get('etag');
  if (etag !== null) headers.etag = etag;
  if (contentType === 'image/svg+xml') headers['content-security-policy'] = SVG_ASSET_POLICY;
  return new Response(await res.arrayBuffer(), { status: 200, headers });
}

function streamCacheHeaders(res: Response, fallbackCacheControl: string): Record<string, string> {
  const headers: Record<string, string> = {
    'cache-control': streamCacheControl(res, fallbackCacheControl),
  };
  for (const name of STREAM_RESPONSE_HEADERS) {
    const value = res.headers.get(name);
    if (value) headers[name] = value;
  }
  return headers;
}

function streamCacheControl(res: Response, fallbackCacheControl: string): string {
  if (fallbackCacheControl !== NO_STORE_CACHE_CONTROL) {
    return fallbackCacheControl;
  }
  return res.headers.get('cache-control') ?? fallbackCacheControl;
}

/** The orchestrator parse target: one steamId keeps the single-POV parse, a steamIds list asks for a multi-POV job. */
export function parseTargetBody(body: Record<string, unknown>): { target_steamid: string } | { target_steamids: string[] } | null {
  const { steamId, steamIds } = body;
  if (typeof steamId === 'string' && steamId && steamIds === undefined) return { target_steamid: steamId };
  if (steamId !== undefined || !Array.isArray(steamIds) || steamIds.length === 0) return null;
  const ids = steamIds.filter((id): id is string => typeof id === 'string' && id !== '');
  return ids.length === steamIds.length ? { target_steamids: ids } : null;
}
