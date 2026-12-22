import { apiFetch } from '../api/edition-fetch.ts';
import { serverError } from '../human-error.ts';
import type { CinematicOptions } from './cinematic.ts';

export const CINEMATIC_PHASES = ['waiting', 'capturing_pov', 'capturing_external', 'editing', 'mixing', 'validating'] as const;
export type CinematicPhase = (typeof CINEMATIC_PHASES)[number];

export const CINEMATIC_PHASE_LABEL: Readonly<Record<CinematicPhase, string>> = {
  waiting: 'En cola',
  capturing_pov: 'Grabando el POV',
  capturing_external: 'Grabando las cámaras externas',
  editing: 'Montando los planos',
  mixing: 'Mezclando el sonido',
  validating: 'Comprobando el vídeo',
};

export type CinematicRunState = {
  active: boolean;
  failed: boolean;
  phase: CinematicPhase | null;
  error: string;
  videos: ReadonlyArray<{ round: number; createdAt: string }>;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function parseCinematicRun(raw: unknown): CinematicRunState {
  const doc = isRecord(raw) ? raw : {};
  const run = isRecord(doc.run) ? doc.run : {};
  const videos = Array.isArray(doc.videos) ? doc.videos : [];
  return {
    active: run.status === 'queued' || run.status === 'running',
    failed: run.status === 'failed',
    phase: CINEMATIC_PHASES.find((phase) => phase === run.phase) ?? null,
    error: typeof run.error === 'string' ? run.error : '',
    videos: videos.flatMap((video) =>
      isRecord(video) && typeof video.round === 'number'
        ? [{ round: video.round, createdAt: typeof video.created_at === 'string' ? video.created_at : '' }]
        : [],
    ),
  };
}

function cinematicRunUrl(jobId: string): string {
  return `/api/demos/${encodeURIComponent(jobId)}/cinematic`;
}

async function readRun(response: Response): Promise<CinematicRunState> {
  const body: unknown = await response.json().catch(() => null);
  if (!response.ok) throw serverError(`cinematic ${response.status}`, response, isRecord(body) ? body.code : undefined);
  return parseCinematicRun(body);
}

export async function fetchCinematicRun(jobId: string, signal?: AbortSignal): Promise<CinematicRunState> {
  return readRun(await apiFetch(cinematicRunUrl(jobId), { cache: 'no-store', signal }));
}

export async function startCinematic(jobId: string, options: CinematicOptions): Promise<CinematicRunState> {
  const body = {
    round: options.round ?? 0,
    song_id: options.songId ?? '',
    intensity: options.intensity,
    cards: options.cards,
    counter: options.counter,
  };
  return readRun(
    await apiFetch(cinematicRunUrl(jobId), { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }),
  );
}

export async function cancelCinematic(jobId: string): Promise<void> {
  const res = await apiFetch(`${cinematicRunUrl(jobId)}/cancel`, { method: 'POST' });
  if (!res.ok && res.status !== 409) throw serverError(`cinematic cancel ${res.status}`, res);
}

export function cinematicFailure(error: string): string {
  return error.startsWith('cancelled:')
    ? 'Has cancelado la Cinemática. Al reintentar se aprovecha lo ya grabado.'
    : 'La última Cinemática no terminó. Al reintentar se aprovecha lo ya grabado.';
}
