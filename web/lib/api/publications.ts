import { apiFetch } from './edition-fetch.ts';
import { renderRevisionFromPrefix } from './render-revision.ts';
import type { HookVariantOutput, Video } from './types.ts';

export type PublicationStatus = 'draft' | 'published';

export type VideoPublication = {
  id: string;
  jobId: string;
  variant: string;
  revision: string;
  segmentId: string;
  platform: 'youtube';
  remoteId: string;
  url: string;
  title: string;
  description: string;
  tags: string[];
  publishedAt?: string;
  status: PublicationStatus;
  viewCount?: number;
  likeCount?: number;
  commentCount?: number;
  avgViewPercentage?: number;
  statsUpdatedAt?: string;
  createdAt: string;
  updatedAt: string;
};

export type YouTubeStatus = {
  connected: boolean;
  connecting: boolean;
  clientIdConfigured: boolean;
  clientIdSource?: string;
  clientId?: string;
  channelId?: string;
  channelTitle?: string;
  scopes: string[];
  expiresAt?: string;
  lastError?: string;
};

export type YouTubeConnectResult = {
  authUrl: string;
  redirectUri: string;
  expiresAt: string;
};

export type PublicationTarget = {
  jobId: string;
  variant: string;
  revision: string;
  segmentId: string;
};

export type PublicationFilter = {
  jobId?: string;
  variant?: string;
  revision?: string;
  segmentId?: string;
  status?: PublicationStatus;
};

export type UpsertPublicationInput = PublicationTarget & {
  id?: string;
  url?: string;
  title: string;
  description: string;
  tags: string[];
  status: PublicationStatus;
};

export type ConnectYouTubeInput = {
  clientId?: string;
  clientSecret?: string;
};

const YOUTUBE_VIDEO_ID_RE = /^[A-Za-z0-9_-]{11}$/;
const YOUTUBE_HOSTS: ReadonlySet<string> = new Set([
  'youtube.com',
  'www.youtube.com',
  'm.youtube.com',
  'music.youtube.com',
]);

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function readString(obj: Record<string, unknown>, key: string): string | undefined {
  const value = Reflect.get(obj, key);
  return typeof value === 'string' && value !== '' ? value : undefined;
}

function readRawString(obj: Record<string, unknown>, key: string): string {
  const value = Reflect.get(obj, key);
  return typeof value === 'string' ? value : '';
}

function readNumber(obj: Record<string, unknown>, key: string): number | undefined {
  const value = Reflect.get(obj, key);
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined;
}

function readStringArray(obj: Record<string, unknown>, key: string): string[] {
  const raw = Reflect.get(obj, key);
  if (!Array.isArray(raw)) return [];
  const out: string[] = [];
  for (const item of raw) {
    if (typeof item === 'string' && item !== '') out.push(item);
  }
  return out;
}

export function extractYouTubeVideoId(raw: string): string | null {
  const trimmed = raw.trim();
  if (trimmed === '') return null;
  const candidate = trimmed.includes('://') ? trimmed : `https://${trimmed}`;
  let parsed: URL;
  try {
    parsed = new URL(candidate);
  } catch {
    return null;
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
  const host = parsed.hostname.toLowerCase();
  const segments = parsed.pathname.split('/').filter((seg) => seg !== '');
  let id = '';
  if (host === 'youtu.be') {
    if (segments.length === 1) id = segments[0] ?? '';
  } else if (YOUTUBE_HOSTS.has(host)) {
    if (segments.length === 1 && segments[0] === 'watch') {
      id = parsed.searchParams.get('v') ?? '';
    } else if (
      segments.length >= 2 &&
      (segments[0] === 'shorts' || segments[0] === 'embed' || segments[0] === 'live' || segments[0] === 'v')
    ) {
      id = segments[1] ?? '';
    }
  } else {
    return null;
  }
  return YOUTUBE_VIDEO_ID_RE.test(id) ? id : null;
}

export function canonicalYouTubeUrl(videoId: string): string {
  return `https://www.youtube.com/watch?v=${videoId}`;
}

export function parseTagsText(tagsText: string): string[] {
  const parts = tagsText.split(/[\n,]+/);
  const out: string[] = [];
  const seen = new Set<string>();
  for (const part of parts) {
    const trimmed = part.trim();
    if (trimmed === '') continue;
    const key = trimmed.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(trimmed);
  }
  return out;
}

export function publicationTargetForVideo(options: {
  video: Pick<Video, 'id' | 'jobId' | 'variant' | 'artifactRevision' | 'reviewArtifactPrefix'>;
  short?: string | null;
}): PublicationTarget {
  const jobId = options.video.jobId ?? options.video.id;
  const variant = options.video.variant ?? 'viral-60-clean';
  const revision =
    options.video.artifactRevision ??
    renderRevisionFromPrefix(options.video.reviewArtifactPrefix, jobId, variant) ??
    '';
  const segmentId = (options.short ?? '').trim();
  return { jobId, variant, revision, segmentId };
}

export function findMatchingPublication(
  publications: readonly VideoPublication[],
  target: PublicationTarget,
): VideoPublication | null {
  const exact = publications.find(
    (pub) =>
      pub.jobId === target.jobId &&
      pub.variant === target.variant &&
      pub.revision === target.revision &&
      pub.segmentId === target.segmentId,
  );
  if (exact !== undefined) return exact;
  if (target.revision === '') {
    return (
      publications.find(
        (pub) =>
          pub.jobId === target.jobId &&
          pub.variant === target.variant &&
          pub.segmentId === target.segmentId,
      ) ?? null
    );
  }
  return (
    publications.find(
      (pub) =>
        pub.jobId === target.jobId &&
        pub.variant === target.variant &&
        pub.revision === '' &&
        pub.segmentId === target.segmentId,
    ) ?? null
  );
}

export function enrichHookVariantsWithPublications({
  video,
  publications,
}: {
  video: Pick<Video, 'id' | 'jobId' | 'variant' | 'reviewArtifactPrefix' | 'hookVariants'>;
  publications: readonly VideoPublication[];
}): HookVariantOutput[] {
  const variants = video.hookVariants ?? [];
  if (variants.length === 0) return [];
  const baseTarget = publicationTargetForVideo({ video });
  return variants.map((entry) => {
    const matched = findMatchingPublication(publications, { ...baseTarget, segmentId: entry.name });
    if (matched === null || matched.status !== 'published') return entry;
    const viewCount = matched.viewCount ?? entry.stats?.viewCount;
    const avgViewPercentage = matched.avgViewPercentage ?? entry.stats?.avgViewPercentage;
    if (viewCount === undefined && avgViewPercentage === undefined) return entry;
    return {
      ...entry,
      stats: {
        viewCount,
        avgViewPercentage,
      },
    };
  });
}

export function formatCompactCount(value: number): string {
  if (!Number.isFinite(value)) return '0';
  if (value >= 1000) {
    return new Intl.NumberFormat('es-ES', { notation: 'compact', maximumFractionDigits: 1 }).format(value);
  }
  return new Intl.NumberFormat('es-ES').format(value);
}

export function parseVideoPublication(raw: unknown): VideoPublication | null {
  if (!isRecord(raw)) return null;
  const id = readString(raw, 'id');
  const jobId = readString(raw, 'job_id');
  const variant = readString(raw, 'variant');
  if (id === undefined || jobId === undefined || variant === undefined) return null;
  const statusRaw = readRawString(raw, 'status');
  const status: PublicationStatus = statusRaw === 'published' ? 'published' : 'draft';
  return {
    id,
    jobId,
    variant,
    revision: readRawString(raw, 'revision'),
    segmentId: readRawString(raw, 'segment_id'),
    platform: 'youtube',
    remoteId: readRawString(raw, 'remote_id'),
    url: readRawString(raw, 'url'),
    title: readRawString(raw, 'title'),
    description: readRawString(raw, 'description'),
    tags: readStringArray(raw, 'tags'),
    publishedAt: readString(raw, 'published_at'),
    status,
    viewCount: readNumber(raw, 'view_count'),
    likeCount: readNumber(raw, 'like_count'),
    commentCount: readNumber(raw, 'comment_count'),
    avgViewPercentage: readNumber(raw, 'avg_view_percentage'),
    statsUpdatedAt: readString(raw, 'stats_updated_at'),
    createdAt: readRawString(raw, 'created_at'),
    updatedAt: readRawString(raw, 'updated_at'),
  };
}

export function parseYouTubeStatus(raw: unknown): YouTubeStatus | null {
  if (!isRecord(raw)) return null;
  const connected = Reflect.get(raw, 'connected');
  if (typeof connected !== 'boolean') return null;
  return {
    connected,
    connecting: Reflect.get(raw, 'connecting') === true,
    clientIdConfigured: Reflect.get(raw, 'client_id_configured') === true,
    clientIdSource: readString(raw, 'client_id_source'),
    clientId: readString(raw, 'client_id'),
    channelId: readString(raw, 'channel_id'),
    channelTitle: readString(raw, 'channel_title'),
    scopes: readStringArray(raw, 'scopes'),
    expiresAt: readString(raw, 'expires_at'),
    lastError: readString(raw, 'last_error'),
  };
}

export class PublicationApiError extends Error {
  readonly code?: string;
  readonly status: number;

  constructor(message: string, status: number, code?: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

async function throwApiError(response: Response, fallback: string): Promise<never> {
  const body: unknown = await response.json().catch(() => null);
  const message = isRecord(body) ? readString(body, 'error') ?? fallback : fallback;
  const code = isRecord(body) ? readString(body, 'code') : undefined;
  throw new PublicationApiError(message, response.status, code);
}

export async function fetchVideoPublications(filter?: PublicationFilter & { signal?: AbortSignal }): Promise<VideoPublication[]> {
  const params = new URLSearchParams();
  if (filter?.jobId) params.set('job_id', filter.jobId);
  if (filter?.variant) params.set('variant', filter.variant);
  if (filter?.revision) params.set('revision', filter.revision);
  if (filter?.segmentId) params.set('segment_id', filter.segmentId);
  if (filter?.status) params.set('status', filter.status);
  const query = params.size > 0 ? `?${params.toString()}` : '';
  const response = await apiFetch(`/api/videos/publications${query}`, {
    cache: 'no-store',
    signal: filter?.signal,
  });
  if (!response.ok) return throwApiError(response, 'No se pudieron cargar las publicaciones.');
  const body: unknown = await response.json();
  if (!isRecord(body)) return [];
  const rawList = Reflect.get(body, 'publications');
  if (!Array.isArray(rawList)) return [];
  const out: VideoPublication[] = [];
  for (const item of rawList) {
    const parsed = parseVideoPublication(item);
    if (parsed !== null) out.push(parsed);
  }
  return out;
}

export async function upsertVideoPublication(input: UpsertPublicationInput): Promise<VideoPublication> {
  const response = await apiFetch('/api/videos/publications', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      ...(input.id ? { id: input.id } : {}),
      job_id: input.jobId,
      variant: input.variant,
      revision: input.revision,
      segment_id: input.segmentId,
      platform: 'youtube',
      url: input.url ?? '',
      title: input.title,
      description: input.description,
      tags: input.tags,
      status: input.status,
    }),
  });
  if (!response.ok) return throwApiError(response, 'No se pudo guardar la publicación.');
  const parsed = parseVideoPublication(await response.json());
  if (parsed === null) throw new Error('Respuesta inesperada al guardar la publicación.');
  return parsed;
}

export async function deleteVideoPublication(id: string): Promise<void> {
  const response = await apiFetch(`/api/videos/publications/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  });
  if (!response.ok) return throwApiError(response, 'No se pudo quitar el registro.');
}

export async function refreshPublicationStats(id: string): Promise<VideoPublication> {
  const response = await apiFetch(`/api/videos/publications/${encodeURIComponent(id)}/refresh-stats`, {
    method: 'POST',
  });
  if (!response.ok) return throwApiError(response, 'No se pudieron actualizar las estadísticas de YouTube.');
  const parsed = parseVideoPublication(await response.json());
  if (parsed === null) throw new Error('Respuesta inesperada al leer estadísticas.');
  return parsed;
}

export async function fetchYouTubeStatus(options?: { signal?: AbortSignal }): Promise<YouTubeStatus> {
  const response = await apiFetch('/api/youtube/status', {
    cache: 'no-store',
    signal: options?.signal,
  });
  if (!response.ok) return throwApiError(response, 'No se pudo comprobar la conexión con YouTube.');
  const parsed = parseYouTubeStatus(await response.json());
  if (parsed === null) throw new Error('Respuesta inesperada de YouTube.');
  return parsed;
}

export async function connectYouTube(input?: ConnectYouTubeInput): Promise<YouTubeConnectResult> {
  const hasPayload = Boolean(input?.clientId || input?.clientSecret);
  const response = await apiFetch('/api/youtube/connect', {
    method: 'POST',
    ...(hasPayload
      ? {
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            client_id: input?.clientId ?? '',
            client_secret: input?.clientSecret ?? '',
          }),
        }
      : {}),
  });
  if (!response.ok) return throwApiError(response, 'No se pudo iniciar la conexión con YouTube.');
  const body: unknown = await response.json();
  if (!isRecord(body)) throw new Error('Respuesta inesperada de YouTube.');
  const authUrl = readString(body, 'auth_url');
  const redirectUri = readString(body, 'redirect_uri');
  const expiresAt = readString(body, 'expires_at');
  if (authUrl === undefined || redirectUri === undefined || expiresAt === undefined) {
    throw new Error('Falta la URL de autorización de Google.');
  }
  return { authUrl, redirectUri, expiresAt };
}

export async function disconnectYouTube(): Promise<YouTubeStatus> {
  const response = await apiFetch('/api/youtube/disconnect', {
    method: 'POST',
  });
  if (!response.ok) return throwApiError(response, 'No se pudo desconectar YouTube.');
  const parsed = parseYouTubeStatus(await response.json());
  if (parsed === null) throw new Error('Respuesta inesperada de YouTube.');
  return parsed;
}
