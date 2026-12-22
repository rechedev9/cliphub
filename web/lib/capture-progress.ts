import type { CaptureProgress } from '@/lib/api/types';

export function captureProgressPercent(progress: CaptureProgress): number {
  let raw = 0;
  if (progress.percent !== undefined) {
    raw = progress.percent;
  } else if (progress.total > 0) {
    raw = (progress.done / progress.total) * 100;
  }
  return Math.min(100, Math.max(0, Math.round(raw)));
}

export function parseCaptureProgress(raw: {
  done?: number;
  total?: number;
  percent?: number;
  stage?: string;
  shorts_done?: number;
  shorts_total?: number;
  shortsDone?: number;
  shortsTotal?: number;
} | undefined): CaptureProgress | undefined {
  if (raw === undefined || typeof raw.done !== 'number' || typeof raw.total !== 'number' || raw.total <= 0) {
    return undefined;
  }
  const progress: CaptureProgress = { done: raw.done, total: raw.total };
  if (typeof raw.percent === 'number' && Number.isFinite(raw.percent)) {
    progress.percent = Math.min(100, Math.max(0, Math.round(raw.percent)));
  }
  if (typeof raw.stage === 'string' && raw.stage.trim()) {
    progress.stage = raw.stage.trim().slice(0, 160);
  }
  const shortsTotal = raw.shorts_total ?? raw.shortsTotal;
  if (typeof shortsTotal === 'number' && shortsTotal > 1) {
    progress.shortsTotal = shortsTotal;
    progress.shortsDone = raw.shorts_done ?? raw.shortsDone ?? 0;
  }
  return progress;
}
