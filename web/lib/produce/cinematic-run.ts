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
  round: number | null;
  isPreview: boolean;
  videos: ReadonlyArray<{ round: number; createdAt: string }>;
  recorded: readonly number[];
  preview: { round: number; createdAt: string } | null;
};

export type CinematicStretch = { firstFrame: number; endFrame: number };

export function cinematicStretches(plan: { fps: number; totalFrames: number; accents: ReadonlyArray<{ frame: number }> }) {
  const length = 6 * plan.fps;
  const around = (frame: number): CinematicStretch => {
    const firstFrame = Math.max(0, Math.min(frame - length / 2, plan.totalFrames - length));
    return { firstFrame, endFrame: Math.min(plan.totalFrames, firstFrame + length) };
  };
  return [
    { label: 'Inicio', ...around(0) },
    ...plan.accents.map((accent, index) => ({ label: `Baja ${index + 1}`, ...around(accent.frame) })),
    { label: 'Final', ...around(plan.totalFrames) },
  ];
}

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
    round: isRecord(run.options) && typeof run.options.round === 'number' ? run.options.round : null,
    isPreview: run.preview === true,
    videos: videos.flatMap((video) =>
      isRecord(video) && typeof video.round === 'number'
        ? [{ round: video.round, createdAt: typeof video.created_at === 'string' ? video.created_at : '' }]
        : [],
    ),
    recorded: Array.isArray(doc.recorded) ? doc.recorded.filter((round): round is number => typeof round === 'number') : [],
    preview:
      isRecord(doc.preview) && typeof doc.preview.round === 'number'
        ? { round: doc.preview.round, createdAt: typeof doc.preview.created_at === 'string' ? doc.preview.created_at : '' }
        : null,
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

export async function startCinematic(
  jobId: string,
  options: CinematicOptions,
  stretch?: CinematicStretch,
): Promise<CinematicRunState> {
  const body = {
    round: options.round ?? 0,
    song_id: options.songId ?? '',
    intensity: options.intensity,
    cards: options.cards,
    counter: options.counter,
    preview: stretch ? { first_frame: stretch.firstFrame, end_frame: stretch.endFrame } : undefined,
  };
  return readRun(
    await apiFetch(cinematicRunUrl(jobId), { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }),
  );
}

export async function cancelCinematic(jobId: string): Promise<void> {
  const res = await apiFetch(`${cinematicRunUrl(jobId)}/cancel`, { method: 'POST' });
  if (!res.ok && res.status !== 409) throw serverError(`cinematic cancel ${res.status}`, res);
}

export function cinematicFailure(error: string, isPreview: boolean): string {
  if (isPreview) return 'La vista previa no se pudo montar. Puedes pedirla otra vez.';
  return error.startsWith('cancelled:')
    ? 'Has cancelado la Cinemática. Al reintentar se aprovecha lo ya grabado.'
    : 'La última Cinemática no terminó. Al reintentar se aprovecha lo ya grabado.';
}
