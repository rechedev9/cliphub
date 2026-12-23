import { apiFetch } from './edition-fetch.ts';
import { DEFAULT_EDIT_CONFIG } from './reel-store.ts';
import type { Video } from './types.ts';

const ID_PREFIX = 'cinematic__';

export type CinematicVideo = {
  jobId: string;
  round: number;
  player: string;
  map: string;
  createdAt: number;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function parseCinematicVideos(raw: unknown): CinematicVideo[] {
  const list = isRecord(raw) ? raw.videos : undefined;
  if (!Array.isArray(list)) return [];
  const out: CinematicVideo[] = [];
  for (const row of list) {
    if (!isRecord(row)) continue;
    const { job_id: jobId, round, player, map, created_at: createdAt } = row;
    if (typeof jobId !== 'string' || typeof round !== 'number' || !Number.isInteger(round)) continue;
    const created = typeof createdAt === 'string' ? Date.parse(createdAt) : Number.NaN;
    out.push({
      jobId,
      round,
      player: typeof player === 'string' ? player : '',
      map: typeof map === 'string' && map !== '' ? map : 'Unknown',
      createdAt: Number.isFinite(created) ? created : 0,
    });
  }
  return out;
}

export function cinematicVideoUrl(jobId: string, round: number): string {
  return `/api/demos/${encodeURIComponent(jobId)}/cinematic/videos/${round}`;
}

export function isCinematicVideoId(id: string): boolean {
  return id.startsWith(ID_PREFIX);
}

export function cinematicVideo(video: CinematicVideo): Video {
  const out: Video = {
    id: `${ID_PREFIX}${video.jobId}__${video.round}`,
    jobId: video.jobId,
    title: `Cinemática · Ronda ${video.round}`,
    map: video.map,
    score: '',
    mode: 'clean',
    editConfig: { ...DEFAULT_EDIT_CONFIG, format: 'landscape-16x9', matchRecap: false },
    status: 'ready',
    recovered: true,
    publishable: false,
    cinematic: true,
    createdAt: video.createdAt,
    downloadUrl: `${cinematicVideoUrl(video.jobId, video.round)}?v=${video.createdAt}`,
  };
  if (video.player) out.targetName = video.player;
  return out;
}

export async function listCinematicVideos(): Promise<Video[]> {
  const res = await apiFetch('/api/cinematic/videos', { cache: 'no-store' });
  if (!res.ok) return [];
  return parseCinematicVideos(await res.json()).map(cinematicVideo);
}

export async function deleteCinematicVideo(id: string): Promise<void> {
  const [jobId, round] = id.slice(ID_PREFIX.length).split('__');
  if (!jobId || !round) throw new Error('Reel desconocido.');
  const res = await apiFetch(cinematicVideoUrl(jobId, Number(round)), { method: 'DELETE' });
  if (!res.ok && res.status !== 404) throw new Error(`Studio respondió ${res.status}`);
}
