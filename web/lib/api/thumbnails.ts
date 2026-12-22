import { dataPlane } from './dataplane.ts';
import { apiFetch } from './edition-fetch.ts';
import { pinCoverRevision, pinRenderRevision } from './render-revision.ts';

export type CoverCandidate = {
  index: number;
  tick: number;
  timeSeconds: number;
  weapon?: string;
  victim?: string;
  headshot?: boolean;
  wallbang?: boolean;
  clutchVs?: number;
  clutchWon?: boolean;
  previewUrl: string;
};

export type CoverCandidates = {
  jobId: string;
  variant: string;
  name: string;
  hasCover: boolean;
  selectedIndex: number | null;
  selectedTimeSeconds: number | null;
  coverUpdatedAt?: string;
  candidates: CoverCandidate[];
};

export type CoverTarget = {
  jobId: string;
  variant: string;
  name: string;
  revision?: string;
};

export type SelectCoverInput = CoverTarget & {
  killIndex?: number;
  timeSeconds?: number;
};

function isObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function readString(obj: Record<string, unknown>, key: string): string | undefined {
  const value = Reflect.get(obj, key);
  return typeof value === 'string' && value !== '' ? value : undefined;
}

function readNumber(obj: Record<string, unknown>, key: string): number | undefined {
  const value = Reflect.get(obj, key);
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined;
}

function readBool(obj: Record<string, unknown>, key: string): boolean | undefined {
  const value = Reflect.get(obj, key);
  return typeof value === 'boolean' ? value : undefined;
}

function parseCandidate(raw: unknown, target: CoverTarget): CoverCandidate | null {
  if (!isObject(raw)) return null;
  const index = readNumber(raw, 'index');
  const tick = readNumber(raw, 'tick');
  const timeSeconds = readNumber(raw, 'time_seconds');
  if (index === undefined || tick === undefined || timeSeconds === undefined) return null;
  const dp = dataPlane();
  const previewUrl = pinRenderRevision(
    dp.coverCandidatePreviewUrl(target.jobId, target.variant, target.name, index),
    target.revision,
  );
  return {
    index,
    tick,
    timeSeconds,
    weapon: readString(raw, 'weapon'),
    victim: readString(raw, 'victim'),
    headshot: readBool(raw, 'headshot'),
    wallbang: readBool(raw, 'wallbang'),
    clutchVs: readNumber(raw, 'clutch_vs'),
    clutchWon: readBool(raw, 'clutch_won'),
    previewUrl,
  };
}

export function parseCoverCandidates(raw: unknown, target: CoverTarget): CoverCandidates | null {
  if (!isObject(raw)) return null;
  const jobId = readString(raw, 'job_id') ?? target.jobId;
  const variant = readString(raw, 'variant') ?? target.variant;
  const name = readString(raw, 'name') ?? target.name;
  const rawList = Reflect.get(raw, 'candidates');
  const candidates: CoverCandidate[] = [];
  if (Array.isArray(rawList)) {
    for (const item of rawList) {
      const parsed = parseCandidate(item, target);
      if (parsed !== null) candidates.push(parsed);
    }
  }
  const selectedIndex = readNumber(raw, 'selected_index') ?? null;
  const selectedTimeSeconds = readNumber(raw, 'selected_time_seconds') ?? null;
  return {
    jobId,
    variant,
    name,
    hasCover: readBool(raw, 'has_cover') === true,
    selectedIndex,
    selectedTimeSeconds,
    coverUpdatedAt: readString(raw, 'cover_updated_at'),
    candidates,
  };
}

async function readErrorText(response: Response): Promise<string> {
  try {
    const body: unknown = await response.json();
    if (isObject(body)) {
      const msg = readString(body, 'error');
      if (msg) return msg;
    }
  } catch {
  }
  return `Error ${response.status}`;
}

export async function fetchCoverCandidates(target: CoverTarget & { signal?: AbortSignal }): Promise<CoverCandidates> {
  const dp = dataPlane();
  const url = pinRenderRevision(dp.coverCandidatesUrl(target.jobId, target.variant, target.name), target.revision);
  const response = await apiFetch(url, { cache: 'no-store', signal: target.signal });
  if (!response.ok) throw new Error(await readErrorText(response));
  const parsed = parseCoverCandidates(await response.json(), target);
  if (parsed === null) throw new Error('No se pudieron leer las capturas de este vídeo.');
  return parsed;
}

export async function selectCoverFrame(input: SelectCoverInput): Promise<CoverCandidates> {
  const dp = dataPlane();
  const payload: { name: string; kill_index?: number; time_seconds?: number } = { name: input.name };
  if (input.killIndex !== undefined) payload.kill_index = input.killIndex;
  else if (input.timeSeconds !== undefined) payload.time_seconds = input.timeSeconds;
  const response = await apiFetch(pinRenderRevision(dp.selectCoverUrl(input.jobId, input.variant), input.revision), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  if (!response.ok) throw new Error(await readErrorText(response));
  const parsed = parseCoverCandidates(await response.json(), input);
  if (parsed === null) throw new Error('No se pudo actualizar la miniatura.');
  return parsed;
}

export type ThumbnailTemplate = 'none' | 'editorial';

export type ThumbnailExportOptions = {
  template?: ThumbnailTemplate;
  title?: string;
};

export function selectedCoverThumbnailUrl(target: CoverTarget, version?: string): string {
  const dp = dataPlane();
  return pinCoverRevision(dp.coverUrl(target.jobId, target.variant, target.name), target.revision, version);
}

export function thumbnailExportUrl(baseUrl: string, options?: ThumbnailExportOptions): string {
  if (!options || options.template !== 'editorial') return baseUrl;
  const [pathPart, queryPart = ''] = baseUrl.split('?', 2);
  const params = new URLSearchParams(queryPart);
  params.set('template', 'editorial');
  const trimmedTitle = options.title?.trim();
  if (trimmedTitle) params.set('title', trimmedTitle);
  return `${pathPart}?${params.toString()}`;
}
