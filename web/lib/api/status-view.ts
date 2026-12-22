import type { EditConfig, JobStatusView } from './types.ts';
import type { RenderStatus } from './reel-reconcile.ts';
import { parseEffectiveEditConfig, parseEffectiveRenderMusic, type EffectiveRenderMusic } from './render-hydration.ts';
import { parseCaptureProgress } from '../capture-progress.ts';

/** `/status` and batch-status job half, as the proxy whitelists it. */
export type RawStatusView = {
  status: string;
  failure_reason?: string;
  failure_code?: string;
  progress?: { done?: number; total?: number; percent?: number; stage?: string; shorts_done?: number; shorts_total?: number; shortsDone?: number; shortsTotal?: number };
  generate?: { variant: string; active: boolean; failure_reason?: string; failure_code?: string; failed_at?: string };
  recording_warnings?: unknown;
};

/** `/renders/{variant}` and batch-status render half. */
export type RawRenderView = {
  status?: string;
  /** `renderplan.RenderVariantState.Error`: the render failure text. */
  error?: string;
  warnings?: string[];
  videos?: string[];
  covers?: string[];
  selected_covers?: Record<string, { kill_index?: number; time_seconds?: number; updated_at?: string }>;
  artifact_prefix?: string;
  segment_ids?: unknown;
  music?: unknown;
  edit?: {
    format?: EditConfig['format'];
    killEffect?: EditConfig['killEffect'];
    transition?: EditConfig['transition'];
    intro?: boolean;
    outro?: boolean;
    hook_text?: boolean;
    hook?: string;
    hook_variants?: string[];
    kill_counter?: boolean;
    centered_killfeed?: boolean;
    vertical_hud?: boolean;
    vertical_hud_theme?: string;
    radar?: boolean;
    radar_position?: string;
    radar_size?: string;
    radar_opacity?: number;
    cover_strategy?: EditConfig['coverStrategy'];
    intro_text?: string;
    outro_text?: string;
  };
};

export type RenderView = {
  status: RenderStatus;
  failureReason?: string;
  warnings?: string[];
  videoName?: string;
  videoNames?: string[];
  coverName?: string;
  coverNames?: string[];
  selectedCovers?: Record<string, { killIndex: number; timeSeconds: number; updatedAt?: string }>;
  artifactPrefix?: string;
  segmentIds?: string[];
  editConfig?: EditConfig;
  effectiveMusic?: EffectiveRenderMusic;
};

export function parseStatusView(data: RawStatusView): JobStatusView {
  const full: JobStatusView = { status: data.status };
  if (data.failure_reason) full.failureReason = data.failure_reason;
  if (data.failure_code) full.failureCode = data.failure_code;
  const parsed = parseCaptureProgress(data.progress);
  if (parsed) full.captureProgress = parsed;
  const run = data.generate;
  if (run?.active) full.generateRun = { variant: run.variant, active: true };
  else if (run?.failure_reason) {
    full.generateRun = { variant: run.variant, active: false, reason: run.failure_reason, code: run.failure_code, failedAt: run.failed_at };
  }
  if (Array.isArray(data.recording_warnings)) {
    const warnings = data.recording_warnings.filter((w): w is string => typeof w === 'string' && w.length > 0);
    if (warnings.length > 0) full.recordingWarnings = warnings;
  }
  return full;
}

export const KNOWN_RENDER_STATUSES = new Set<RenderStatus>(['queued', 'rendering', 'ready', 'review_required', 'failed']);

export function parseRenderView(data: RawRenderView): RenderView {
  const status: RenderStatus =
    data.status && KNOWN_RENDER_STATUSES.has(data.status as RenderStatus) ? (data.status as RenderStatus) : 'none';
  const coverNames = Array.isArray(data.covers)
    ? data.covers.filter((name): name is string => typeof name === 'string' && name.length > 0)
    : undefined;
  const segmentIds = Array.isArray(data.segment_ids)
    ? data.segment_ids.filter((id): id is string => typeof id === 'string' && id.length > 0)
    : undefined;
  const videoNames = Array.isArray(data.videos)
    ? data.videos.filter((name): name is string => typeof name === 'string' && name.length > 0)
    : undefined;
  const selectedCovers = parseSelectedCovers(data.selected_covers);
  return {
    status,
    failureReason: data.error,
    warnings: data.warnings,
    videoName: data.videos?.[0],
    videoNames,
    coverName: coverNames?.[0],
    coverNames,
    selectedCovers,
    artifactPrefix: data.artifact_prefix,
    segmentIds,
    editConfig: parseEffectiveEditConfig(data.edit),
    effectiveMusic: parseEffectiveRenderMusic(data.music),
  };
}

function parseSelectedCovers(
  raw: RawRenderView['selected_covers'],
): Record<string, { killIndex: number; timeSeconds: number; updatedAt?: string }> | undefined {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined;
  const out: Record<string, { killIndex: number; timeSeconds: number; updatedAt?: string }> = {};
  let count = 0;
  for (const [key, entry] of Object.entries(raw)) {
    if (!entry || typeof entry !== 'object') continue;
    if (typeof entry.kill_index !== 'number' || typeof entry.time_seconds !== 'number') continue;
    out[key] = {
      killIndex: entry.kill_index,
      timeSeconds: entry.time_seconds,
      updatedAt: typeof entry.updated_at === 'string' && entry.updated_at !== '' ? entry.updated_at : undefined,
    };
    count += 1;
  }
  return count > 0 ? out : undefined;
}

/**
 * The item-level read failure of one `/batch-status` row, or undefined when the
 * row was read cleanly. The server sends a message string; an object body is
 * still read as a failure so a shape change degrades to "unknown", never to
 * "job gone" (which latches the reel) or "no render yet" (which re-drives it).
 */
export function batchItemError(raw: unknown, code: unknown): string | undefined {
  if (typeof raw === 'string' || typeof raw === 'number' || typeof raw === 'boolean') {
    const text = String(raw).trim();
    return text === '' || text === 'false' ? undefined : text;
  }
  if (typeof raw === 'object' && raw !== null) {
    const fields = raw as { message?: unknown; error?: unknown; code?: unknown };
    for (const field of [fields.message, fields.error, fields.code]) {
      if (typeof field === 'string' && field.trim() !== '') return field.trim();
    }
    return 'batch-status could not read this reel';
  }
  if (typeof code === 'string' && code.trim() !== '') return code.trim();
  return undefined;
}
