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
  if (typeof raw.shorts_total === 'number' && raw.shorts_total > 1) {
    progress.shortsTotal = raw.shorts_total;
    progress.shortsDone = typeof raw.shorts_done === 'number' ? raw.shorts_done : 0;
  }
  return progress;
}
