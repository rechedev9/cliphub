import type { Video, VideoStatus } from '../api/types.ts';
import { RESULTS_HREF } from '../clips/routes.ts';

export const CREATING_PATH = `${RESULTS_HREF}/creando` as const;
export const CREATING_QUERY = { video: 'video', series: 'series' } as const;

export function creatingHref(videoId: string, seriesId?: string | null): string {
  const params = new URLSearchParams({ [CREATING_QUERY.video]: videoId });
  if (seriesId) params.set(CREATING_QUERY.series, seriesId);
  return `${CREATING_PATH}?${params.toString()}`;
}

export const CREATING_STEPS = ['Grabar', 'Montar', 'Listo'] as const;

export function creatingStep(status: VideoStatus): number {
  if (status === 'ready') return 2;
  return status === 'composing' ? 1 : 0;
}

export function cancelNeedsConfirm(video: Pick<Video, 'status' | 'captureProgress'>): boolean {
  if (video.status === 'composing') return true;
  return video.status === 'recording' && (video.captureProgress?.done ?? 0) > 0;
}

export function waitsOnSameDemo(video: Video, videos: readonly Video[]): boolean {
  if (video.status !== 'queued') return false;
  return videos.some(
    (other) =>
      other.id !== video.id && other.jobId === video.jobId && (other.status === 'recording' || other.status === 'composing'),
  );
}

const CS2_START_SECONDS = 120;
const WORK_PER_VIDEO_SECOND = 4;

export function shortWorkMinutes(videoSeconds: number): number {
  return Math.ceil((CS2_START_SECONDS + videoSeconds * WORK_PER_VIDEO_SECOND) / 60);
}

export type CreatingPlan = { minutes: number; capture: boolean };

const PLAN_KEY = 'cliphub.creating.';

export function rememberCreatingPlan(videoId: string, plan: CreatingPlan): void {
  try {
    sessionStorage.setItem(`${PLAN_KEY}${videoId}`, JSON.stringify(plan));
  } catch {}
}

export function parseCreatingPlan(raw: string | null): CreatingPlan | null {
  if (raw === null) return null;
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    return null;
  }
  if (typeof value !== 'object' || value === null) return null;
  const minutes: unknown = Reflect.get(value, 'minutes');
  const capture: unknown = Reflect.get(value, 'capture');
  if (typeof minutes !== 'number' || !Number.isFinite(minutes) || typeof capture !== 'boolean') return null;
  return { minutes, capture };
}

export function recallCreatingPlan(videoId: string): CreatingPlan | null {
  try {
    return parseCreatingPlan(sessionStorage.getItem(`${PLAN_KEY}${videoId}`));
  } catch {
    return null;
  }
}
