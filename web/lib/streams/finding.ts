import type { StreamDownloadProgress, StreamJob, StreamPlay, StreamPlayScan } from '../api/streams.ts';
import { acquireProgressView } from './acquire-progress.ts';

export type FindingView = { stage: string; percent?: number; detail?: string };

export function findingHeading(downloading: boolean): string {
  return downloading ? 'Trayendo el vídeo' : 'Buscando tus jugadas';
}

export type FindingPhase =
  | { kind: 'download'; search: boolean; download: StreamDownloadProgress | undefined }
  | { kind: 'search'; downloaded: boolean; progress: number };

export function findingView(phase: FindingPhase): FindingView {
  if (phase.kind === 'search') {
    const share = Math.min(1, Math.max(0, phase.progress));
    return { stage: 'Buscando jugadas', percent: Math.floor(phase.downloaded ? 50 + share * 50 : share * 100) };
  }
  const view = acquireProgressView(phase.download);
  const detail = phase.download === undefined ? undefined : view.detail;
  if (view.percent === undefined) {
    const preparing = phase.download?.percent !== undefined && phase.download.percent >= 100;
    if (!preparing) return { stage: view.stage, detail };
    return { stage: view.stage, percent: phase.search ? 50 : 100 };
  }
  return { stage: view.stage, detail, percent: phase.search ? Math.floor(view.percent / 2) : view.percent };
}

export type TapeMark = { id: string; label: string; leftPercent: number };

export function tapeMarks(plays: readonly StreamPlay[], durationSeconds: number): TapeMark[] {
  if (!Number.isFinite(durationSeconds) || durationSeconds <= 0) return [];
  return plays.map((play) => ({
    id: play.id,
    label: play.label,
    leftPercent: Math.min(100, Math.max(0, ((play.kill_seconds[0] ?? play.start_seconds) / durationSeconds) * 100)),
  }));
}

export function awaitsFirstSearch(job: Pick<StreamJob, 'source_kind' | 'edit_plan'>, clipCount: number): boolean {
  return job.source_kind === 'vod' && clipCount === 0;
}

export function searchInProgress(scan: StreamPlayScan | undefined): boolean {
  return scan?.status === 'idle' || scan?.status === 'running';
}
