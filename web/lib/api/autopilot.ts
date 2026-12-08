import { apiFetch } from './edition-fetch.ts';
import type { SteamImportCredentials } from './steam-import.ts';
import { SERVICE_UNAVAILABLE_CODE, STEAM_CODES } from './types.ts';

export const AUTOPILOT_MATCHES_ENDPOINT = '/api/autopilot/matches';
export const AUTOPILOT_SCAN_ENDPOINT = '/api/autopilot/scan';
export const AUTOPILOT_SETTINGS_ENDPOINT = '/api/autopilot/settings';
export const FACEIT_DEMO_NOT_IN_DOWNLOADS_CODE = 'faceit_demo_not_in_downloads' as const;

export type AutopilotSource = 'steam' | 'faceit';
export type AutopilotStatus = 'new' | 'imported' | 'dismissed';

export type AutopilotProposedMoment = {
  readonly id: string;
  readonly segmentId: string;
  readonly round: number;
  readonly score: number;
  readonly personalScore?: number;
  readonly kills: number;
  readonly weapons: readonly string[];
  readonly reasonCodes: readonly string[];
};

export type AutopilotMatch = {
  readonly id: string;
  readonly source: AutopilotSource;
  readonly externalId: string;
  readonly playerName?: string;
  readonly map?: string;
  readonly playedAt: string;
  readonly shareCode?: string;
  readonly faceitRoomUrl?: string;
  readonly status: AutopilotStatus;
  readonly jobId?: string;
  readonly jobStatus?: string;
  readonly jobFailureReason?: string;
  readonly proposedMoments: readonly AutopilotProposedMoment[];
  readonly discoveredAt: string;
};

export type AutopilotSettings = {
  readonly enabled: boolean;
  readonly scanIntervalMinutes: number;
};

export type AutopilotMatchesList = {
  readonly matches: readonly AutopilotMatch[];
  readonly settings: AutopilotSettings;
};

export type AutopilotScanResult = {
  readonly newCount: number;
  readonly scannedAt: string;
  readonly warnings: readonly string[];
  readonly matches: readonly AutopilotMatch[];
};

export type AutopilotImportInput = {
  readonly credentials?: SteamImportCredentials;
  readonly demoPath?: string;
};

export type AutopilotImportResult =
  | { readonly kind: 'imported'; readonly jobId: string; readonly status: string; readonly match: AutopilotMatch | null }
  | { readonly kind: 'needCredentials'; readonly message: string }
  | { readonly kind: 'faceitDemoMissing'; readonly message: string; readonly roomUrl?: string }
  | { readonly kind: 'unavailable'; readonly message: string }
  | { readonly kind: 'offline' }
  | { readonly kind: 'failed'; readonly message: string; readonly code?: string };

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function stringOrUndefined(value: unknown): string | undefined {
  return typeof value === 'string' && value !== '' ? value : undefined;
}

function stringList(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.filter((item): item is string => typeof item === 'string' && item !== '');
}

export function parseAutopilotProposedMoment(raw: unknown): AutopilotProposedMoment | null {
  if (!isRecord(raw)) return null;
  const segmentId = Reflect.get(raw, 'segment_id');
  const round = Reflect.get(raw, 'round');
  const score = Reflect.get(raw, 'score');
  if (typeof segmentId !== 'string' || typeof round !== 'number' || typeof score !== 'number') {
    return null;
  }
  const id = stringOrUndefined(Reflect.get(raw, 'id')) ?? segmentId;
  const personalScoreRaw = Reflect.get(raw, 'personal_score');
  const eventsRaw = Reflect.get(raw, 'events');
  const killsRaw = isRecord(eventsRaw) ? Reflect.get(eventsRaw, 'kills') : undefined;
  return {
    id,
    segmentId,
    round,
    score,
    personalScore: typeof personalScoreRaw === 'number' ? personalScoreRaw : undefined,
    kills: typeof killsRaw === 'number' ? killsRaw : 0,
    weapons: stringList(Reflect.get(raw, 'weapons')),
    reasonCodes: stringList(Reflect.get(raw, 'reason_codes')),
  };
}

export function parseAutopilotMatch(raw: unknown): AutopilotMatch | null {
  if (!isRecord(raw)) return null;
  const id = Reflect.get(raw, 'id');
  const source = Reflect.get(raw, 'source');
  const externalId = Reflect.get(raw, 'external_id');
  const status = Reflect.get(raw, 'status');
  const playedAt = Reflect.get(raw, 'played_at');
  const discoveredAt = Reflect.get(raw, 'discovered_at');
  if (
    typeof id !== 'string'
    || (source !== 'steam' && source !== 'faceit')
    || typeof externalId !== 'string'
    || (status !== 'new' && status !== 'imported' && status !== 'dismissed')
    || typeof playedAt !== 'string'
  ) {
    return null;
  }
  const rawProposed = Reflect.get(raw, 'proposed_moments');
  const proposedMoments = Array.isArray(rawProposed)
    ? rawProposed.flatMap((entry) => {
        const parsed = parseAutopilotProposedMoment(entry);
        return parsed === null ? [] : [parsed];
      })
    : [];
  return {
    id,
    source,
    externalId,
    playerName: stringOrUndefined(Reflect.get(raw, 'player_name')),
    map: stringOrUndefined(Reflect.get(raw, 'map')),
    playedAt,
    shareCode: stringOrUndefined(Reflect.get(raw, 'share_code')),
    faceitRoomUrl: stringOrUndefined(Reflect.get(raw, 'faceit_room_url')),
    status,
    jobId: stringOrUndefined(Reflect.get(raw, 'job_id')),
    jobStatus: stringOrUndefined(Reflect.get(raw, 'job_status')),
    jobFailureReason: stringOrUndefined(Reflect.get(raw, 'job_failure_reason')),
    proposedMoments,
    discoveredAt: typeof discoveredAt === 'string' ? discoveredAt : playedAt,
  };
}

export function parseAutopilotSettings(raw: unknown): AutopilotSettings {
  if (!isRecord(raw)) {
    return { enabled: true, scanIntervalMinutes: 15 };
  }
  const enabled = Reflect.get(raw, 'enabled');
  const interval = Reflect.get(raw, 'scan_interval_minutes');
  return {
    enabled: typeof enabled === 'boolean' ? enabled : true,
    scanIntervalMinutes: typeof interval === 'number' && interval >= 1 ? interval : 15,
  };
}

function parseMatchesArray(raw: unknown): AutopilotMatch[] {
  if (!Array.isArray(raw)) return [];
  return raw.flatMap((entry) => {
    const parsed = parseAutopilotMatch(entry);
    return parsed === null ? [] : [parsed];
  });
}

export async function listAutopilotMatches(options?: {
  readonly status?: AutopilotStatus;
  readonly limit?: number;
  readonly signal?: AbortSignal;
}): Promise<AutopilotMatchesList> {
  const query = new URLSearchParams();
  if (options?.status) query.set('status', options.status);
  if (options?.limit) query.set('limit', String(options.limit));
  const suffix = query.size > 0 ? `?${query.toString()}` : '';
  const res = await apiFetch(`${AUTOPILOT_MATCHES_ENDPOINT}${suffix}`, {
    cache: 'no-store',
    signal: options?.signal,
  });
  if (!res.ok) throw new Error(`autopilot matches ${res.status}`);
  const body: unknown = await res.json();
  if (!isRecord(body)) return { matches: [], settings: parseAutopilotSettings(null) };
  return {
    matches: parseMatchesArray(Reflect.get(body, 'matches')),
    settings: parseAutopilotSettings(Reflect.get(body, 'settings')),
  };
}

export async function scanAutopilotMatches(): Promise<AutopilotScanResult> {
  const res = await apiFetch(AUTOPILOT_SCAN_ENDPOINT, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: '{}',
    cache: 'no-store',
  });
  if (!res.ok) throw new Error(`autopilot scan ${res.status}`);
  const body: unknown = await res.json();
  if (!isRecord(body)) {
    return { newCount: 0, scannedAt: '', warnings: [], matches: [] };
  }
  const newCount = Reflect.get(body, 'new_count');
  const scannedAt = Reflect.get(body, 'scanned_at');
  return {
    newCount: typeof newCount === 'number' ? newCount : 0,
    scannedAt: typeof scannedAt === 'string' ? scannedAt : '',
    warnings: stringList(Reflect.get(body, 'warnings')),
    matches: parseMatchesArray(Reflect.get(body, 'matches')),
  };
}

export async function dismissAutopilotMatch(id: string): Promise<AutopilotMatch | null> {
  const res = await apiFetch(`${AUTOPILOT_MATCHES_ENDPOINT}/${encodeURIComponent(id)}/dismiss`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: '{}',
    cache: 'no-store',
  });
  if (!res.ok) throw new Error(`autopilot dismiss ${res.status}`);
  return parseAutopilotMatch(await res.json());
}

export async function importAutopilotMatch(
  id: string,
  input?: AutopilotImportInput,
): Promise<AutopilotImportResult> {
  const payload: Record<string, string> = {};
  if (input?.credentials) {
    payload.username = input.credentials.username;
    payload.password = input.credentials.password;
    payload.guard = input.credentials.guard;
  }
  if (input?.demoPath) {
    payload.demo_path = input.demoPath;
  }
  let res: Response;
  try {
    res = await apiFetch(`${AUTOPILOT_MATCHES_ENDPOINT}/${encodeURIComponent(id)}/import`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(payload),
      cache: 'no-store',
    });
  } catch (err) {
    return { kind: 'failed', message: `No se pudo contactar con el servicio local: ${String(err)}` };
  }
  const body: unknown = await res.json().catch(() => ({}));
  if (res.ok || res.status === 201) {
    const jobId = isRecord(body) ? stringOrUndefined(Reflect.get(body, 'job_id')) ?? stringOrUndefined(Reflect.get(body, 'id')) ?? '' : '';
    const status = isRecord(body) ? stringOrUndefined(Reflect.get(body, 'status')) ?? '' : '';
    const match = isRecord(body) ? parseAutopilotMatch(Reflect.get(body, 'match')) : null;
    return { kind: 'imported', jobId, status, match };
  }
  const code = isRecord(body) ? stringOrUndefined(Reflect.get(body, 'code')) : undefined;
  const error = isRecord(body) ? stringOrUndefined(Reflect.get(body, 'error')) : undefined;
  const roomUrl = isRecord(body) ? stringOrUndefined(Reflect.get(body, 'room_url')) : undefined;
  if (res.status === 503 && code === SERVICE_UNAVAILABLE_CODE) {
    return { kind: 'offline' };
  }
  const message = error ?? `Error del servicio (HTTP ${res.status})`;
  if (res.status === 409 && code === STEAM_CODES.credentialsRequired) {
    return { kind: 'needCredentials', message };
  }
  if (res.status === 409 && code === FACEIT_DEMO_NOT_IN_DOWNLOADS_CODE) {
    return { kind: 'faceitDemoMissing', message, roomUrl };
  }
  if (res.status === 409 && code === STEAM_CODES.demoUnavailable) {
    return { kind: 'unavailable', message };
  }
  return { kind: 'failed', message, code };
}

export async function getAutopilotSettings(): Promise<AutopilotSettings> {
  const res = await apiFetch(AUTOPILOT_SETTINGS_ENDPOINT, { cache: 'no-store' });
  if (!res.ok) throw new Error(`autopilot settings ${res.status}`);
  return parseAutopilotSettings(await res.json());
}

export async function saveAutopilotSettings(settings: AutopilotSettings): Promise<AutopilotSettings> {
  const res = await apiFetch(AUTOPILOT_SETTINGS_ENDPOINT, {
    method: 'PUT',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      enabled: settings.enabled,
      scan_interval_minutes: settings.scanIntervalMinutes,
    }),
    cache: 'no-store',
  });
  if (!res.ok) throw new Error(`autopilot settings ${res.status}`);
  return parseAutopilotSettings(await res.json());
}
