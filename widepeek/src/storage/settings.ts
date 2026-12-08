import { CS2_ACTIVE_MAPS, FACEIT_EU_SERVERS } from '../faceit/endpoints.ts';
import { getExtensionApi, type StorageAreaLike, type StorageChangeItem } from '../lib/ext-api.ts';

export interface WidepeekFeatureFlags {
  autoReadyUp: boolean;
  autoAcceptPartyInvites: boolean;
  autoVetoMaps: boolean;
  autoVetoServers: boolean;
  autoCopyServerData: boolean;
  autoConnectServer: boolean;
  matchroomTeamElo: boolean;
  matchroomTeamStats: boolean;
  matchroomMapVetoStats: boolean;
  matchroomPlayerStats: boolean;
  matchroomCountryFlags: boolean;
  matchroomTotalMatches: boolean;
  matchroomSmurfBadge: boolean;
  matchroomEncounters: boolean;
  matchroomStacks: boolean;
  matchroomSteamLinks: boolean;
  partyInviteDetails: boolean;
  focusMode: boolean;
  historyEloDelta: boolean;
  historyLast30Highlight: boolean;
  historyActionButtons: boolean;
  levelProgress: boolean;
  profileExtendedStats: boolean;
  floatingSettingsButton: boolean;
  studioBridgeEnabled: boolean;
}

export interface WidepeekSettings {
  schemaVersion: number;
  enabled: boolean;
  features: WidepeekFeatureFlags;
  autoVetoMapPriority: string[];
  autoVetoServerPriority: string[];
  autoVetoCountdownMs: number;
  autoReadyDelaySec: number;
  autoPartyDelaySec: number;
  autoVetoMapDelaySec: number;
  autoVetoServerDelaySec: number;
  autoConnectDelaySec: number;
  encountersMatchLimit: number;
  floatingButtonYPercent: number;
}

export const SETTINGS_STORAGE_KEY = 'widepeek_settings_v1';
export const CURRENT_SETTINGS_SCHEMA_VERSION = 2;
export const MIN_ENCOUNTERS_LIMIT = 30;
export const MAX_ENCOUNTERS_LIMIT = 200;
export const DEFAULT_AUTO_VETO_COUNTDOWN_MS = 1500;

export const DEFAULT_FEATURE_FLAGS: WidepeekFeatureFlags = {
  autoReadyUp: false,
  autoAcceptPartyInvites: false,
  autoVetoMaps: false,
  autoVetoServers: false,
  autoCopyServerData: true,
  autoConnectServer: false,
  matchroomTeamElo: true,
  matchroomTeamStats: true,
  matchroomMapVetoStats: true,
  matchroomPlayerStats: true,
  matchroomCountryFlags: true,
  matchroomTotalMatches: true,
  matchroomSmurfBadge: true,
  matchroomEncounters: true,
  matchroomStacks: true,
  matchroomSteamLinks: true,
  partyInviteDetails: true,
  focusMode: false,
  historyEloDelta: true,
  historyLast30Highlight: true,
  historyActionButtons: true,
  levelProgress: true,
  profileExtendedStats: true,
  floatingSettingsButton: true,
  studioBridgeEnabled: false,
};

export const DEFAULT_SETTINGS: WidepeekSettings = {
  schemaVersion: CURRENT_SETTINGS_SCHEMA_VERSION,
  enabled: true,
  features: { ...DEFAULT_FEATURE_FLAGS },
  autoVetoMapPriority: [...CS2_ACTIVE_MAPS],
  autoVetoServerPriority: [...FACEIT_EU_SERVERS],
  autoVetoCountdownMs: DEFAULT_AUTO_VETO_COUNTDOWN_MS,
  autoReadyDelaySec: 3,
  autoPartyDelaySec: 3,
  autoVetoMapDelaySec: 2,
  autoVetoServerDelaySec: 2,
  autoConnectDelaySec: 10,
  encountersMatchLimit: 100,
  floatingButtonYPercent: 78,
};

export function clampNumber(value: number, min: number, max: number, fallback: number): number {
  if (!Number.isFinite(value)) {
    return fallback;
  }
  return Math.min(max, Math.max(min, value));
}

export function normalizeStringList(raw: unknown, fallback: readonly string[]): string[] {
  if (!Array.isArray(raw)) {
    return [...fallback];
  }
  const seen = new Set<string>();
  const cleaned: string[] = [];
  for (const item of raw) {
    if (typeof item === 'string') {
      const trimmed = item.trim();
      if (trimmed.length > 0 && !seen.has(trimmed)) {
        seen.add(trimmed);
        cleaned.push(trimmed);
      }
    }
  }
  return cleaned.length > 0 ? cleaned : [...fallback];
}

export function normalizeSettings(raw: unknown): WidepeekSettings {
  if (!raw || typeof raw !== 'object') {
    return {
      ...DEFAULT_SETTINGS,
      features: { ...DEFAULT_FEATURE_FLAGS },
      autoVetoMapPriority: [...DEFAULT_SETTINGS.autoVetoMapPriority],
      autoVetoServerPriority: [...DEFAULT_SETTINGS.autoVetoServerPriority],
    };
  }

  const record = raw as Record<string, unknown>;
  const rawFeatures =
    record.features && typeof record.features === 'object'
      ? (record.features as Record<string, unknown>)
      : {};

  const features: WidepeekFeatureFlags = { ...DEFAULT_FEATURE_FLAGS };
  for (const key of Object.keys(DEFAULT_FEATURE_FLAGS) as Array<keyof WidepeekFeatureFlags>) {
    if (typeof rawFeatures[key] === 'boolean') {
      features[key] = rawFeatures[key];
    }
  }

  const readNum = (field: string, min: number, max: number, fallback: number): number => {
    const val = record[field];
    return Math.round(clampNumber(typeof val === 'number' ? val : fallback, min, max, fallback));
  };

  return {
    schemaVersion: CURRENT_SETTINGS_SCHEMA_VERSION,
    enabled: typeof record.enabled === 'boolean' ? record.enabled : true,
    features,
    autoVetoMapPriority: normalizeStringList(record.autoVetoMapPriority, CS2_ACTIVE_MAPS),
    autoVetoServerPriority: normalizeStringList(record.autoVetoServerPriority, FACEIT_EU_SERVERS),
    autoVetoCountdownMs: readNum('autoVetoCountdownMs', 500, 20000, DEFAULT_AUTO_VETO_COUNTDOWN_MS),
    autoReadyDelaySec: readNum('autoReadyDelaySec', 1, 10, DEFAULT_SETTINGS.autoReadyDelaySec),
    autoPartyDelaySec: readNum('autoPartyDelaySec', 1, 10, DEFAULT_SETTINGS.autoPartyDelaySec),
    autoVetoMapDelaySec: readNum('autoVetoMapDelaySec', 1, 20, DEFAULT_SETTINGS.autoVetoMapDelaySec),
    autoVetoServerDelaySec: readNum('autoVetoServerDelaySec', 1, 20, DEFAULT_SETTINGS.autoVetoServerDelaySec),
    autoConnectDelaySec: readNum('autoConnectDelaySec', 1, 120, DEFAULT_SETTINGS.autoConnectDelaySec),
    encountersMatchLimit: readNum('encountersMatchLimit', MIN_ENCOUNTERS_LIMIT, MAX_ENCOUNTERS_LIMIT, 100),
    floatingButtonYPercent: readNum('floatingButtonYPercent', 8, 92, DEFAULT_SETTINGS.floatingButtonYPercent),
  };
}

function getSyncAndLocalStorage(): { primary: StorageAreaLike | null; fallback: StorageAreaLike | null } {
  const api = getExtensionApi();
  if (!api?.storage) {
    return { primary: null, fallback: null };
  }
  const syncArea = api.storage.sync ?? null;
  const localArea = api.storage.local ?? null;
  return { primary: syncArea ?? localArea, fallback: localArea };
}

export async function loadSettings(): Promise<WidepeekSettings> {
  const { primary, fallback } = getSyncAndLocalStorage();
  if (!primary) {
    return normalizeSettings(null);
  }
  try {
    const data = await primary.get(SETTINGS_STORAGE_KEY);
    if (data[SETTINGS_STORAGE_KEY] !== undefined && data[SETTINGS_STORAGE_KEY] !== null) {
      return normalizeSettings(data[SETTINGS_STORAGE_KEY]);
    }
  } catch {
  }
  if (fallback && fallback !== primary) {
    try {
      const localData = await fallback.get(SETTINGS_STORAGE_KEY);
      if (
        localData[SETTINGS_STORAGE_KEY] !== undefined &&
        localData[SETTINGS_STORAGE_KEY] !== null
      ) {
        return normalizeSettings(localData[SETTINGS_STORAGE_KEY]);
      }
    } catch {
      return normalizeSettings(null);
    }
  }
  return normalizeSettings(null);
}

export async function saveSettings(settings: WidepeekSettings): Promise<WidepeekSettings> {
  const normalized = normalizeSettings(settings);
  const { primary, fallback } = getSyncAndLocalStorage();
  if (!primary) {
    return normalized;
  }
  try {
    await primary.set({ [SETTINGS_STORAGE_KEY]: normalized });
  } catch {
    if (fallback && fallback !== primary) {
      try {
        await fallback.set({ [SETTINGS_STORAGE_KEY]: normalized });
      } catch {
      }
    }
  }
  return normalized;
}

export async function patchFeatureFlag(
  key: keyof WidepeekFeatureFlags,
  enabled: boolean,
): Promise<WidepeekSettings> {
  const current = await loadSettings();
  return saveSettings({
    ...current,
    features: {
      ...current.features,
      [key]: enabled,
    },
  });
}

export function subscribeSettings(listener: (next: WidepeekSettings) => void): () => void {
  const api = getExtensionApi();
  if (!api?.storage?.onChanged) {
    return () => {};
  }
  const handler = (changes: Record<string, StorageChangeItem>, areaName: string) => {
    if (areaName !== 'sync' && areaName !== 'local') {
      return;
    }
    const change = changes[SETTINGS_STORAGE_KEY];
    if (!change) {
      return;
    }
    if (change.newValue !== undefined) {
      listener(normalizeSettings(change.newValue));
    } else {
      listener(normalizeSettings(null));
    }
  };
  api.storage.onChanged.addListener(handler);
  return () => {
    api.storage?.onChanged?.removeListener(handler);
  };
}
