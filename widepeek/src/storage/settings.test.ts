import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { registerHooks } from 'node:module';
import { afterEach, test } from 'node:test';
import { fileURLToPath } from 'node:url';

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (
      specifier.startsWith('.') &&
      !specifier.endsWith('.ts') &&
      !specifier.endsWith('.js') &&
      context.parentURL
    ) {
      const tsUrl = new URL(`${specifier}.ts`, context.parentURL);
      if (existsSync(fileURLToPath(tsUrl))) {
        return nextResolve(tsUrl.href, context);
      }
    }
    return nextResolve(specifier, context);
  },
});

const {
  CURRENT_SETTINGS_SCHEMA_VERSION,
  DEFAULT_AUTO_VETO_COUNTDOWN_MS,
  DEFAULT_FEATURE_FLAGS,
  DEFAULT_SETTINGS,
  MAX_ENCOUNTERS_LIMIT,
  MIN_ENCOUNTERS_LIMIT,
  SETTINGS_STORAGE_KEY,
  clampNumber,
  loadSettings,
  normalizeSettings,
  normalizeStringList,
  patchFeatureFlag,
  saveSettings,
  subscribeSettings,
} = await import('./settings.ts');

interface MockStorageArea {
  get(keys: string): Promise<Record<string, unknown>>;
  set(items: Record<string, unknown>): Promise<void>;
}

interface MockChrome {
  storage: {
    sync?: MockStorageArea;
    local?: MockStorageArea;
    onChanged?: {
      addListener(
        fn: (
          changes: Record<string, { oldValue?: unknown; newValue?: unknown }>,
          areaName: string,
        ) => void,
      ): void;
      removeListener(
        fn: (
          changes: Record<string, { oldValue?: unknown; newValue?: unknown }>,
          areaName: string,
        ) => void,
      ): void;
    };
  };
}

const globalRecord = globalThis as unknown as {
  chrome?: MockChrome;
  browser?: MockChrome;
};

const originalChrome = globalRecord.chrome;
const originalBrowser = globalRecord.browser;

afterEach(() => {
  if (originalChrome === undefined) {
    delete globalRecord.chrome;
  } else {
    globalRecord.chrome = originalChrome;
  }
  if (originalBrowser === undefined) {
    delete globalRecord.browser;
  } else {
    globalRecord.browser = originalBrowser;
  }
});

test('clampNumber clamps within range and handles non-finite inputs', () => {
  assert.equal(clampNumber(50, 10, 100, 25), 50);
  assert.equal(clampNumber(2, 10, 100, 25), 10);
  assert.equal(clampNumber(250, 10, 100, 25), 100);
  assert.equal(clampNumber(Number.NaN, 10, 100, 25), 25);
  assert.equal(clampNumber(Number.POSITIVE_INFINITY, 10, 100, 25), 25);
});

test('normalizeStringList trims, deduplicates, and falls back when invalid or empty', () => {
  assert.deepEqual(normalizeStringList(null, ['a', 'b']), ['a', 'b']);
  assert.deepEqual(normalizeStringList(['', '   ', 42], ['a', 'b']), ['a', 'b']);
  assert.deepEqual(
    normalizeStringList([' de_mirage ', 'de_mirage', 'de_nuke', 123, ''], ['a']),
    ['de_mirage', 'de_nuke'],
  );
});

test('normalizeSettings applies defaults, merges flags, enabled toggle, and clamps numeric bounds', () => {
  const fromNull = normalizeSettings(null);
  assert.deepEqual(fromNull, DEFAULT_SETTINGS);
  assert.equal(fromNull.enabled, true);

  const normalized = normalizeSettings({
    schemaVersion: 99,
    enabled: false,
    features: {
      autoReadyUp: true,
      focusMode: 'yes',
      matchroomTeamStats: false,
      matchroomCountryFlags: false,
      matchroomTotalMatches: false,
      matchroomSmurfBadge: false,
      autoConnectServer: true,
      historyActionButtons: false,
    },
    autoVetoMapPriority: ['de_dust2'],
    autoVetoServerPriority: ['Germany', 'Germany'],
    autoVetoCountdownMs: 100,
    autoReadyDelaySec: 0,
    autoPartyDelaySec: -4,
    autoVetoMapDelaySec: 0.2,
    autoVetoServerDelaySec: 0,
    autoConnectDelaySec: 0,
    encountersMatchLimit: 999,
    floatingButtonYPercent: 2,
  });

  assert.equal(normalized.schemaVersion, CURRENT_SETTINGS_SCHEMA_VERSION);
  assert.equal(normalized.enabled, false);
  assert.equal(normalized.features.autoReadyUp, true);
  assert.equal(normalized.features.focusMode, DEFAULT_FEATURE_FLAGS.focusMode);
  assert.equal(normalized.features.matchroomTeamStats, false);
  assert.equal(normalized.features.matchroomCountryFlags, false);
  assert.equal(normalized.features.matchroomTotalMatches, false);
  assert.equal(normalized.features.matchroomSmurfBadge, false);
  assert.equal(normalized.features.autoConnectServer, true);
  assert.equal(normalized.features.historyActionButtons, false);
  assert.deepEqual(normalized.autoVetoMapPriority, ['de_dust2']);
  assert.deepEqual(normalized.autoVetoServerPriority, ['Germany']);
  assert.equal(normalized.autoVetoCountdownMs, 500);
  assert.equal(normalized.autoReadyDelaySec, 1);
  assert.equal(normalized.autoPartyDelaySec, 1);
  assert.equal(normalized.autoVetoMapDelaySec, 1);
  assert.equal(normalized.autoVetoServerDelaySec, 1);
  assert.equal(normalized.autoConnectDelaySec, 1);
  assert.equal(normalized.encountersMatchLimit, MAX_ENCOUNTERS_LIMIT);
  assert.equal(normalized.floatingButtonYPercent, 8);

  const upperAndFallback = normalizeSettings({
    enabled: 'nope',
    autoVetoCountdownMs: 99999,
    autoReadyDelaySec: 50,
    autoPartyDelaySec: 25,
    autoVetoMapDelaySec: 99,
    autoVetoServerDelaySec: 45,
    autoConnectDelaySec: 999,
    encountersMatchLimit: 1,
    floatingButtonYPercent: 99,
  });
  assert.equal(upperAndFallback.enabled, true);
  assert.equal(upperAndFallback.autoVetoCountdownMs, 20000);
  assert.equal(upperAndFallback.autoReadyDelaySec, 10);
  assert.equal(upperAndFallback.autoPartyDelaySec, 10);
  assert.equal(upperAndFallback.autoVetoMapDelaySec, 20);
  assert.equal(upperAndFallback.autoVetoServerDelaySec, 20);
  assert.equal(upperAndFallback.autoConnectDelaySec, 120);
  assert.equal(upperAndFallback.encountersMatchLimit, MIN_ENCOUNTERS_LIMIT);
  assert.equal(upperAndFallback.floatingButtonYPercent, 92);
  assert.equal(upperAndFallback.features.matchroomTeamStats, true);
  assert.equal(upperAndFallback.features.matchroomCountryFlags, true);
  assert.equal(upperAndFallback.features.matchroomTotalMatches, true);
  assert.equal(upperAndFallback.features.matchroomSmurfBadge, true);
  assert.equal(upperAndFallback.features.autoConnectServer, false);
  assert.equal(upperAndFallback.features.historyActionButtons, true);
  assert.equal(upperAndFallback.features.studioBridgeEnabled, false);

  const roundedAndNonNumber = normalizeSettings({
    autoReadyDelaySec: 3.6,
    autoPartyDelaySec: '5',
    autoVetoMapDelaySec: Number.NaN,
    autoVetoServerDelaySec: 12.4,
    autoConnectDelaySec: 44.6,
  });
  assert.equal(roundedAndNonNumber.autoReadyDelaySec, 4);
  assert.equal(roundedAndNonNumber.autoPartyDelaySec, DEFAULT_SETTINGS.autoPartyDelaySec);
  assert.equal(roundedAndNonNumber.autoVetoMapDelaySec, DEFAULT_SETTINGS.autoVetoMapDelaySec);
  assert.equal(roundedAndNonNumber.autoVetoServerDelaySec, 12);
  assert.equal(roundedAndNonNumber.autoConnectDelaySec, 45);
});

test('loadSettings, saveSettings, and patchFeatureFlag work with and without extension storage', async () => {
  delete globalRecord.chrome;
  delete globalRecord.browser;

  const noStorage = await loadSettings();
  assert.equal(noStorage.autoVetoCountdownMs, DEFAULT_AUTO_VETO_COUNTDOWN_MS);

  const syncData: Record<string, unknown> = {};
  const localData: Record<string, unknown> = {};

  globalRecord.chrome = {
    storage: {
      sync: {
        get: async (key) => ({ [key]: syncData[key] }),
        set: async (items) => {
          Object.assign(syncData, items);
        },
      },
      local: {
        get: async (key) => ({ [key]: localData[key] }),
        set: async (items) => {
          Object.assign(localData, items);
        },
      },
    },
  };

  await saveSettings({
    ...DEFAULT_SETTINGS,
    enabled: false,
    encountersMatchLimit: 150,
  });
  const loaded = await loadSettings();
  assert.equal(loaded.enabled, false);
  assert.equal(loaded.encountersMatchLimit, 150);

  const patched = await patchFeatureFlag('autoReadyUp', true);
  assert.equal(patched.features.autoReadyUp, true);
  assert.equal(patched.enabled, false);
  assert.equal(patched.encountersMatchLimit, 150);

  const patchedConnect = await patchFeatureFlag('autoConnectServer', true);
  assert.equal(patchedConnect.features.autoConnectServer, true);
  const patchedTeamStats = await patchFeatureFlag('matchroomTeamStats', false);
  assert.equal(patchedTeamStats.features.matchroomTeamStats, false);
  const patchedBridge = await patchFeatureFlag('studioBridgeEnabled', true);
  assert.equal(patchedBridge.features.studioBridgeEnabled, true);

  localData[SETTINGS_STORAGE_KEY] = { encountersMatchLimit: 60 };
  globalRecord.chrome.storage.sync = {
    get: async () => {
      throw new Error('sync quota error');
    },
    set: async () => {
      throw new Error('sync quota error');
    },
  };

  const fallbackLoaded = await loadSettings();
  assert.equal(fallbackLoaded.encountersMatchLimit, 60);

  await saveSettings({ ...DEFAULT_SETTINGS, encountersMatchLimit: 80 });
  const savedLocal = localData[SETTINGS_STORAGE_KEY] as { encountersMatchLimit: number };
  assert.equal(savedLocal.encountersMatchLimit, 80);

  globalRecord.chrome.storage.sync = {
    get: async () => ({}),
    set: async () => {
      throw new Error('sync quota error');
    },
  };
  const localWhenSyncEmpty = await loadSettings();
  assert.equal(localWhenSyncEmpty.encountersMatchLimit, 80);

  globalRecord.chrome.storage.local = {
    get: async () => {
      throw new Error('local error');
    },
    set: async () => {
      throw new Error('local error');
    },
  };
  const savedBothFail = await saveSettings({ ...DEFAULT_SETTINGS, encountersMatchLimit: 120 });
  assert.equal(savedBothFail.encountersMatchLimit, 120);
});

test('subscribeSettings filters storage change events and unsubscribes cleanly', () => {
  const listeners = new Set<
    (
      changes: Record<string, { oldValue?: unknown; newValue?: unknown }>,
      areaName: string,
    ) => void
  >();

  globalRecord.chrome = {
    storage: {
      onChanged: {
        addListener: (fn) => {
          listeners.add(fn);
        },
        removeListener: (fn) => {
          listeners.delete(fn);
        },
      },
    },
  };

  const received: number[] = [];
  const unsubscribe = subscribeSettings((next) => {
    received.push(next.encountersMatchLimit);
  });

  for (const fn of listeners) {
    fn({ [SETTINGS_STORAGE_KEY]: { newValue: { encountersMatchLimit: 120 } } }, 'managed');
    fn({ other_key: { newValue: { encountersMatchLimit: 40 } } }, 'sync');
    fn({ [SETTINGS_STORAGE_KEY]: { newValue: { encountersMatchLimit: 140 } } }, 'sync');
    fn({ [SETTINGS_STORAGE_KEY]: { newValue: { encountersMatchLimit: 160 } } }, 'local');
    fn({ [SETTINGS_STORAGE_KEY]: { oldValue: { encountersMatchLimit: 160 } } }, 'sync');
  }

  assert.deepEqual(received, [140, 160, DEFAULT_SETTINGS.encountersMatchLimit]);
  unsubscribe();
  assert.equal(listeners.size, 0);
});
