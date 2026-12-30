import type { AffiliateFamily, KeyDropStyle } from './types.ts';
import { ifNoneMatchInit, readConditionalJSON, type ConditionalJSONCache } from './conditional-json.ts';
import { uploadForm, type UploadProgress } from './upload.ts';
import { apiFetch } from './edition-fetch.ts';

/** Stream-jobs client; separate from the demo /api/jobs surface. */

type StreamJobStatus = 'acquiring' | 'uploaded' | 'ready' | 'rendering' | 'rendered' | 'failed';

/** The API omits zero values, so a job whose source was never probed carries an empty probe. */
type StreamProbe = {
  width?: number;
  height?: number;
  duration_seconds?: number;
  audio_codec?: string;
};

/** A crop rectangle normalized to 0..1 of the source frame. */
export type NormalizedRect = { x: number; y: number; width: number; height: number };

export type StreamVariant =
  | 'streamer-vertical-stack-40-60'
  | 'streamer-vertical-stack'
  | 'streamer-fullframe-nocam'
  | 'streamer-landscape-16x9';

/**
 * Layout picker copy. The shares are the output bands in
 * internal/streamclips/variants.go: 768/1152 px for the 40/60 default and
 * 520/1400 px (27/73) for the legacy stack, both a single camera band on top.
 */
export const STREAM_VARIANTS: { value: StreamVariant; label: string; subtitle: string; needsFaceCrop: boolean }[] = [
  {
    value: 'streamer-vertical-stack-40-60',
    label: 'Cámara grande',
    subtitle: 'Cámara arriba (40 %), partida debajo',
    needsFaceCrop: true,
  },
  {
    value: 'streamer-vertical-stack',
    label: 'Cámara compacta',
    subtitle: 'Cámara arriba (27 %), más partida',
    needsFaceCrop: true,
  },
  { value: 'streamer-fullframe-nocam', label: 'Solo juego', subtitle: 'Partida a pantalla completa', needsFaceCrop: false },
];

export function streamVariantMeta(variant: StreamVariant): { label: string; needsFaceCrop: boolean; landscape: boolean } {
  if (variant === 'streamer-landscape-16x9') return { label: 'Horizontal 16:9', needsFaceCrop: false, landscape: true };
  return { ...(STREAM_VARIANTS.find((entry) => entry.value === variant) ?? STREAM_VARIANTS[0]), landscape: false };
}

/** Burned-in text line; times are source seconds from clip start. */
export type StreamTextOverlay = {
  text: string;
  position_y: number;
  start_seconds?: number;
  end_seconds?: number;
  /** Output pixels, 24..120; omitted means the default 64. */
  font_size?: number;
};

/** Optional per-clip edit; absent means the clip is rendered untouched. */
export type StreamClipEdit = {
  speed?: number;
  source_volume?: number;
  fade_in_seconds?: number;
  fade_out_seconds?: number;
  text_overlays?: StreamTextOverlay[];
};

export type StreamClipRange = {
  id: string;
  start_seconds: number;
  end_seconds: number;
  title?: string;
  edit?: StreamClipEdit;
};

/** Two or more moments rendered as one Short, in clip_ids order; mirrors streamclips.ClipGroup. */
export type StreamClipGroup = { id: string; clip_ids: string[]; title?: string };

/** A music catalog track mixed under the clip audio; empty key means none. */
type StreamMusic = { key?: string; volume?: number };

/** Redraws the streamer's own notices centered; position_y is the first row's top. */
type StreamKillFeed = { centered?: boolean; position_y?: number };

/** Light post effects; grade is the mild viral contrast/saturation lift. */
type StreamEffects = { grade?: boolean };

const STREAMER_BANNER_PLATFORMS = ['twitch', 'kick'] as const;
export type StreamerBannerPlatform = (typeof STREAMER_BANNER_PLATFORMS)[number];

/** Optional branded strip rendered over the stream output. */
type StreamerBanner = {
  nick?: string;
  platform?: StreamerBannerPlatform;
  position_y?: number;
  slide_enabled?: boolean;
};

/** Affiliate sponsor plate; empty style disables the overlay. */
export type KeyDropBannerStyle = KeyDropStyle;
type KeyDropBanner = {
  family?: AffiliateFamily | '';
  style?: KeyDropBannerStyle | '';
  code?: string;
  position_y?: number;
  slide_enabled?: boolean;
  /** Visible from this second within each clip (source time from clip start). */
  start_seconds?: number;
  /** Hidden after this second within each clip. */
  end_seconds?: number;
};

export type StreamEditPlan = {
  schema_version: string;
  variant: StreamVariant;
  face_crop?: NormalizedRect;
  /** Explicit human confirmation; default coordinates are never assumed to contain a face. */
  face_crop_reviewed?: boolean;
  gameplay_crop?: NormalizedRect;
  clips: StreamClipRange[];
  groups?: StreamClipGroup[];
  streamer_banner?: StreamerBanner;
  keydrop_banner?: KeyDropBanner;
  music?: StreamMusic;
  effects?: StreamEffects;
  kill_feed?: StreamKillFeed;
  updated_at?: string;
};

/** A short clip edited as one Short, or a full VOD that yields a summary and Shorts. */
export type StreamSourceKind = 'clip' | 'vod';

export type StreamJob = {
  id: string;
  status: StreamJobStatus;
  /** Missing on projects created before VODs existed; read it as a clip. */
  source_kind?: StreamSourceKind;
  title?: string;
  source_url?: string;
  probe?: StreamProbe;
  /** Full plan on GET /api/streams/{id}; the list omits it and sends `clip_count` and `short_count` instead. */
  edit_plan?: StreamEditPlan;
  clip_count?: number;
  /** Videos the plan exports: a joined group of moments is one. */
  short_count?: number;
  failure_reason?: string;
  failure_code?: string;
  created_at: string;
  updated_at?: string;
  /** Immutable, published render artifacts available to the Library. */
  rendered_outputs?: StreamRenderedOutput[];
  /** The server could not safely recover this job's published output metadata. */
  rendered_outputs_unavailable?: boolean;
  /** Set only while a render is encoding. */
  render_progress?: StreamRenderProgress;
  /** Live yt-dlp progress, only while `acquiring` and once the download reported any. */
  download_progress?: StreamDownloadProgress;
};

/** One update for the track being downloaded; a YouTube source fetches video, then audio. */
export type StreamDownloadProgress = {
  audio_only?: boolean;
  downloaded_bytes: number;
  total_bytes?: number;
  total_estimated?: boolean;
  /** Absent when the length is unknown (a live stream): keep the bar indeterminate. */
  percent?: number;
  eta_seconds?: number;
};

type StreamRenderVideo = { clip_id: string; title?: string; key: string; duration_seconds?: number };
export type StreamRenderStatus = 'queued' | 'rendering' | 'rendered' | 'failed' | 'none';
export type StreamRenderedOutput = {
  artifact_revision: string;
  variant: string;
  clip_id: string;
  artifact_name: string;
  title?: string;
  duration_seconds?: number;
  format: 'video/mp4';
  aspect_ratio: '9:16' | '16:9';
  video_url: string;
  cover_url?: string;
  render_status: StreamRenderStatus | string;
  stale: boolean;
  review_required: boolean;
  warnings?: string[];
};
export const STREAM_RENDER_ERROR_CODE = {
  superseded: 'render_superseded',
} as const;
type StreamRenderErrorCode =
  (typeof STREAM_RENDER_ERROR_CODE)[keyof typeof STREAM_RENDER_ERROR_CODE];
/** Live encode progress of a running render. `clip` is 1-based, out of `clips`. */
export type StreamRenderProgress = {
  variant: string;
  percent: number;
  clip: number;
  clips: number;
};

export type StreamRenderState = {
  status: StreamRenderStatus;
  videos: StreamRenderVideo[];
  published?: boolean;
  warnings?: string[];
  error?: string;
  error_code?: StreamRenderErrorCode | string;
  delivery?: { name: string; kind: string; key: string }[];
  /** Set only while the render is encoding. */
  render_progress?: StreamRenderProgress;
};

/** A run of the recording player's kills found in the source kill feed, or a voice peak with no kill. */
export type StreamPlay = {
  id: string;
  label: string;
  start_seconds: number;
  end_seconds: number;
  kill_seconds: number[];
  score: number;
  /** Absent on plays saved before voice peaks: those are kills. */
  kind?: 'kill' | 'voice_peak';
  /** The voice peaks inside the play. */
  voice_seconds?: number[];
  /** How far the loudest peak rose over the streamer's usual level, in dB. */
  voice_db?: number;
  /** A shout loud enough to be on purpose. */
  marked?: boolean;
  warmup?: boolean;
  warmup_unchecked?: boolean;
};

/** The voice peak settings of a scan; sensitivity runs from 1 (only big shouts) to 5. */
export type StreamVoiceSettings = { enabled: boolean; sensitivity: number };

export type StreamVoiceScan = StreamVoiceSettings & {
  status: 'off' | 'done' | 'no_audio' | 'no_voice' | 'failed';
  /** The detection ran on the game mix: no mic track was found, or with quiet_mic it was too quiet to use. */
  mix?: boolean;
  quiet_mic?: boolean;
  peaks: number;
};

export type StreamPlayScan = {
  status: 'idle' | 'running' | 'done' | 'failed';
  /** 0..1 of the source scanned while running. */
  progress: number;
  plays: StreamPlay[];
  error?: string;
  /** Absent on a scan saved before voice peaks. */
  voice?: StreamVoiceScan;
  warmup_checked?: boolean;
};

export type StreamSummary = {
  status: 'idle' | 'running' | 'done' | 'failed';
  /** 0..1 of the summary encoded while running. */
  progress: number;
  play_count?: number;
  /** The plays in the summary, in source order. */
  play_ids?: string[];
  duration_seconds?: number;
  error?: string;
  rendered_at?: string;
  subtitles_notice?: string;
};

type StreamImportInput = { title?: string; sourceKind?: StreamSourceKind };
export type StreamFileImportInput = StreamImportInput & { onUploadProgress?: (progress: UploadProgress) => void };

export interface StreamsApiClient {
  createFromUrl(input: StreamImportInput & { sourceUrl: string }): Promise<StreamJob>;
  createFromFile(file: File, input: StreamFileImportInput): Promise<StreamJob>;
  listJobs(): Promise<StreamJob[]>;
  getJob(id: string): Promise<StreamJob | null>;
  /** 404 is success; 409 (still acquiring/rendering) and 503 throw with `code`. */
  deleteJob(id: string): Promise<void>;
  /** One rendered clip; 404 is success, 409 (that variant still rendering) throws with `code`. */
  deleteVideo(id: string, variant: string, clipId: string): Promise<void>;
  /** Same-origin URL for a <video> element to pull the job's source MP4. */
  sourceUrl(id: string): string;
  getEditPlan(id: string): Promise<StreamEditPlan>;
  putEditPlan(id: string, plan: StreamEditPlan): Promise<StreamEditPlan>;
  startRender(id: string, variant: StreamVariant, expectedEditPlanUpdatedAt: string): Promise<StreamRenderState>;
  getRenderState(id: string, variant: StreamVariant): Promise<StreamRenderState>;
  getPlays(id: string): Promise<StreamPlayScan>;
  /** Starts the kill-feed scan of the source; answers at once with the running state. */
  startPlayScan(id: string, voice: StreamVoiceSettings): Promise<StreamPlayScan>;
  getSummary(id: string): Promise<StreamSummary>;
  /** Renders the chosen plays into one landscape video; answers at once. */
  startSummary(id: string, playIds: readonly string[]): Promise<StreamSummary>;
  /** Same-origin URL for a <video>/download link to the summary. */
  summaryVideoUrl(id: string, renderedAt?: string): string;
  /** Same-origin URL for a <video>/download link to a rendered Short. */
  videoUrl(id: string, variant: StreamVariant, clipId: string, revision?: string): string;
  deliveryUrl(id: string, variant: StreamVariant, name: string): string;
}

/** Throws an Error (carrying any upstream `code` and the HTTP `status`) for a non-2xx response. */
async function throwResponseError(res: Response): Promise<never> {
  const body = (await res.json().catch(() => null)) as { error?: unknown; code?: unknown } | null;
  const message = body && typeof body.error === 'string' ? body.error : `request failed (${res.status})`;
  const err = new Error(message) as Error & { code?: string; status?: number };
  err.status = res.status;
  if (body && typeof body.code === 'string') err.code = body.code;
  throw err;
}

async function readJson<T>(res: Response): Promise<T> {
  if (!res.ok) await throwResponseError(res);
  return (await res.json()) as T;
}

/** RealStreamsApiClient talks to the same-origin /api/streams/* proxy routes. */
export class RealStreamsApiClient implements StreamsApiClient {
  private jobsListCache: ConditionalJSONCache<StreamJob[]> | null = null;

  async createFromUrl(input: StreamImportInput & { sourceUrl: string }): Promise<StreamJob> {
    return readJson<StreamJob>(
      await apiFetch('/api/streams', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ source_url: input.sourceUrl, title: input.title, source_kind: input.sourceKind }),
      }),
    );
  }

  async createFromFile(file: File, input: StreamFileImportInput): Promise<StreamJob> {
    const form = new FormData();
    form.append('video', file, file.name);
    form.append('config', JSON.stringify({ title: input.title || undefined, source_kind: input.sourceKind }));
    return readJson<StreamJob>(await uploadForm({ url: '/api/streams', body: form, onProgress: input.onUploadProgress }));
  }

  async listJobs(): Promise<StreamJob[]> {
    const cache = this.jobsListCache;
    const res = await apiFetch('/api/streams', ifNoneMatchInit(cache?.etag));
    const next = await readConditionalJSON(res, cache, async (response) => {
      const data = await readJson<{ jobs?: StreamJob[] } | StreamJob[]>(response);
      return Array.isArray(data) ? data : (data.jobs ?? []);
    });
    this.jobsListCache = next;
    return next.value;
  }

  async getJob(id: string): Promise<StreamJob | null> {
    const res = await apiFetch(`/api/streams/${id}`, { cache: 'no-store' });
    if (res.status === 404) return null;
    return readJson<StreamJob>(res);
  }

  async deleteJob(id: string): Promise<void> {
    const res = await apiFetch(`/api/streams/${id}`, { method: 'DELETE' });
    if (res.status !== 404 && !res.ok) await throwResponseError(res);
  }

  async deleteVideo(id: string, variant: string, clipId: string): Promise<void> {
    const res = await apiFetch(`/api/streams/${id}/renders/${variant}/videos/${clipId}`, { method: 'DELETE' });
    if (res.status !== 404 && !res.ok) await throwResponseError(res);
  }

  sourceUrl(id: string): string {
    return `/api/streams/${id}/source`;
  }

  async getEditPlan(id: string): Promise<StreamEditPlan> {
    return readJson<StreamEditPlan>(await apiFetch(`/api/streams/${id}/edit-plan`, { cache: 'no-store' }));
  }

  async putEditPlan(id: string, plan: StreamEditPlan): Promise<StreamEditPlan> {
    return readJson<StreamEditPlan>(
      await apiFetch(`/api/streams/${id}/edit-plan`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(plan),
      }),
    );
  }

  async startRender(id: string, variant: StreamVariant, expectedEditPlanUpdatedAt: string): Promise<StreamRenderState> {
    return readJson<StreamRenderState>(
      await apiFetch(`/api/streams/${id}/renders/${variant}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ expected_edit_plan_updated_at: expectedEditPlanUpdatedAt }),
      }),
    );
  }

  async getRenderState(id: string, variant: StreamVariant): Promise<StreamRenderState> {
    const res = await apiFetch(`/api/streams/${id}/renders/${variant}`, { cache: 'no-store' });
    if (res.status === 404) return { status: 'none', videos: [] };
    return readJson<StreamRenderState>(res);
  }

  async getPlays(id: string): Promise<StreamPlayScan> {
    return readJson<StreamPlayScan>(await apiFetch(`/api/streams/${id}/plays`, { cache: 'no-store' }));
  }

  async startPlayScan(id: string, voice: StreamVoiceSettings): Promise<StreamPlayScan> {
    return readJson<StreamPlayScan>(
      await apiFetch(`/api/streams/${id}/plays`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ voice: voice.enabled, voice_sensitivity: voice.sensitivity }),
      }),
    );
  }

  async getSummary(id: string): Promise<StreamSummary> {
    return readJson<StreamSummary>(await apiFetch(`/api/streams/${id}/summary`, { cache: 'no-store' }));
  }

  async startSummary(id: string, playIds: readonly string[]): Promise<StreamSummary> {
    return readJson<StreamSummary>(
      await apiFetch(`/api/streams/${id}/summary`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ play_ids: playIds }),
      }),
    );
  }

  summaryVideoUrl(id: string, renderedAt?: string): string {
    const base = `/api/streams/${id}/summary/video`;
    return renderedAt ? `${base}?v=${encodeURIComponent(renderedAt)}` : base;
  }

  videoUrl(id: string, variant: StreamVariant, clipId: string, revision?: string): string {
    return `/api/streams/${id}/renders/${variant}/videos/${clipId}${revision ? `?v=${encodeURIComponent(revision)}` : ''}`;
  }

  deliveryUrl(id: string, variant: StreamVariant, name: string): string {
    return `/api/streams/${id}/renders/${variant}/delivery/${encodeURIComponent(name)}`;
  }
}

export const streamsApi: StreamsApiClient = new RealStreamsApiClient();

;
