const SHORT_DRAFT_PREFIX = 'cliphub.short-draft.v1.';
const SHORT_SUMMARY_SUFFIX = '.resumen';
const FULL_DEMO_DRAFT_PREFIX = 'cliphub.full-demo.draft.v1:';
const STREAM_DRAFT_PREFIX = 'cliphub.stream-draft.';

export type DraftKind = 'short' | 'summary' | 'full-demo' | 'stream';

export type StudioDraftEntry = {
  readonly kind: DraftKind;
  readonly id: string;
  readonly name?: string;
  readonly seconds?: number;
  readonly batchSize?: number;
  readonly storageKey: string;
  readonly savedAt: number | null;
  readonly href: string;
};

type ReadableStorage = Pick<Storage, 'length' | 'key' | 'getItem'>;
type RemovableStorage = ReadableStorage & Pick<Storage, 'removeItem'>;

export type DraftStoragePair = {
  readonly session?: ReadableStorage | null;
  readonly local?: ReadableStorage | null;
};

export type MutableDraftStoragePair = {
  readonly session?: RemovableStorage | null;
  readonly local?: RemovableStorage | null;
};

function defaultStorages(): DraftStoragePair {
  if (typeof window === 'undefined') return { session: null, local: null };
  return {
    session: safeGetStorage(() => window.sessionStorage),
    local: safeGetStorage(() => window.localStorage),
  };
}

function defaultMutableStorages(): MutableDraftStoragePair {
  if (typeof window === 'undefined') return { session: null, local: null };
  return {
    session: safeGetStorage(() => window.sessionStorage),
    local: safeGetStorage(() => window.localStorage),
  };
}

function safeGetStorage<T>(read: () => T): T | null {
  try {
    return read();
  } catch {
    return null;
  }
}

function batchSize(raw: string | null): number | undefined {
  try {
    const data: unknown = JSON.parse(raw ?? 'null');
    if (!data || typeof data !== 'object' || !('editConfig' in data) || !('selectedIds' in data)) return;
    const config = data.editConfig;
    if (config && typeof config === 'object' && 'separateShorts' in config && config.separateShorts === true && Array.isArray(data.selectedIds)) {
      return new Set(data.selectedIds.filter((id) => typeof id === 'string' && id !== '')).size;
    }
  } catch {
    return;
  }
}

const COPY_SUFFIX = /~([a-f0-9-]{36})$/;

export function draftVersion(id: string, version: string | null): string {
  return version && /^[a-f0-9-]{36}$/.test(version) ? id + '~' + version : id;
}

function draftMeta(raw: string | null) {
  try {
    const data: unknown = JSON.parse(raw ?? 'null');
    if (!data || typeof data !== 'object') return {};
    return {
      ...('draftName' in data && typeof data.draftName === 'string' ? { name: data.draftName } : {}),
      ...('estimatedSeconds' in data && typeof data.estimatedSeconds === 'number' && data.estimatedSeconds > 0
        ? { seconds: Math.round(data.estimatedSeconds) } : {}),
    };
  } catch {
    return {};
  }
}

export function changeDraft(storage: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>,
  { key, action, name = '' }: { key: string; action: 'rename' | 'copy' | 'discard'; name?: string }): void {
  if (action === 'discard') {
    storage.removeItem(key);
    return;
  }
  const data: unknown = JSON.parse(storage.getItem(key) ?? 'null');
  if (!data || typeof data !== 'object' || Array.isArray(data)) throw new Error('Borrador no disponible');
  const summary = key.endsWith(SHORT_SUMMARY_SUFFIX);
  const base = (summary ? key.slice(0, -SHORT_SUMMARY_SUFFIX.length) : key).replace(COPY_SUFFIX, '');
  const target = action === 'rename' ? key : draftVersion(base, crypto.randomUUID()) + (summary ? SHORT_SUMMARY_SUFFIX : '');
  storage.setItem(target, JSON.stringify({ ...data, draftName: name.trim(), savedAt: key.startsWith(STREAM_DRAFT_PREFIX) ? new Date().toISOString() : Date.now() }));
}

export function writeDraft(storage: Pick<Storage, 'getItem' | 'setItem'>, { key, data }: { key: string; data: object }): void {
  const { name } = draftMeta(storage.getItem(key));
  storage.setItem(key, JSON.stringify({ ...data, draftName: name, savedAt: Date.now() }));
}

function parseSavedAt(raw: string | null): number | null {
  if (raw === null) return null;
  try {
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== 'object' || parsed === null) return null;
    const value = Reflect.get(parsed, 'savedAt');
    if (typeof value === 'number' && Number.isFinite(value)) return value;
    if (typeof value === 'string') {
      const ms = Date.parse(value);
      return Number.isFinite(ms) ? ms : null;
    }
    return null;
  } catch {
    return null;
  }
}

function storageKeys(storage: ReadableStorage | null | undefined): string[] {
  if (!storage) return [];
  const keys: string[] = [];
  try {
    for (let index = 0; index < storage.length; index += 1) {
      const key = storage.key(index);
      if (key !== null) keys.push(key);
    }
  } catch {
    return [];
  }
  return keys;
}

export function listStudioDrafts(storages: DraftStoragePair = defaultStorages()): StudioDraftEntry[] {
  const entries: StudioDraftEntry[] = [];

  for (const key of storageKeys(storages.session)) {
    if (!key.startsWith(SHORT_DRAFT_PREFIX)) continue;
    const rawId = key.slice(SHORT_DRAFT_PREFIX.length);
    if (rawId === '') continue;
    const isSummary = rawId.endsWith(SHORT_SUMMARY_SUFFIX);
    const versioned = isSummary ? rawId.slice(0, -SHORT_SUMMARY_SUFFIX.length) : rawId;
    const version = versioned.match(COPY_SUFFIX)?.[1];
    const id = versioned.replace(COPY_SUFFIX, '');
    if (id === '') continue;
    let raw: string | null = null;
    try {
      raw = storages.session?.getItem(key) ?? null;
    } catch {
      raw = null;
    }
    const count = isSummary ? undefined : batchSize(raw);
    entries.push({
      ...(count === undefined ? {} : { batchSize: count }),
      kind: isSummary ? 'summary' : 'short',
      id,
      storageKey: key,
      ...draftMeta(raw),
      savedAt: parseSavedAt(raw),
      href: isSummary
        ? `/videos-largos/${encodeURIComponent(id)}?video=resumen` + (version ? '&copia=' + version : '')
        : `/shorts/${encodeURIComponent(id)}` + (version ? '?copia=' + version : ''),
    });
  }

  for (const key of storageKeys(storages.local)) {
    if (key.startsWith(FULL_DEMO_DRAFT_PREFIX)) {
      const versioned = key.slice(FULL_DEMO_DRAFT_PREFIX.length);
      const version = versioned.match(COPY_SUFFIX)?.[1];
      const id = versioned.replace(COPY_SUFFIX, '');
      if (id === '') continue;
      let raw: string | null = null;
      try {
        raw = storages.local?.getItem(key) ?? null;
      } catch {
        raw = null;
      }
      entries.push({
        kind: 'full-demo',
        id,
        storageKey: key,
        ...draftMeta(raw),
        savedAt: parseSavedAt(raw),
        href: `/videos-largos/${encodeURIComponent(id)}` + (version ? '?copia=' + version : ''),
      });
      continue;
    }
    if (key.startsWith(STREAM_DRAFT_PREFIX)) {
      const id = key.slice(STREAM_DRAFT_PREFIX.length);
      if (id === '') continue;
      let raw: string | null = null;
      try {
        raw = storages.local?.getItem(key) ?? null;
      } catch {
        raw = null;
      }
      entries.push({
        kind: 'stream',
        id,
        storageKey: key,
        ...draftMeta(raw),
        savedAt: parseSavedAt(raw),
        href: `/streams/${encodeURIComponent(id)}`,
      });
    }
  }

  return entries.sort((a, b) => (b.savedAt ?? 0) - (a.savedAt ?? 0));
}

export type PruneOrphanDraftsInput = {
  readonly validDemoIds: ReadonlySet<string>;
  readonly validStreamIds: ReadonlySet<string>;
  readonly storages?: MutableDraftStoragePair;
};

export function pruneOrphanDrafts(input: PruneOrphanDraftsInput): string[] {
  const storages = input.storages ?? defaultMutableStorages();
  const removed: string[] = [];
  const drafts = listStudioDrafts(storages);

  for (const draft of drafts) {
    const keep =
      draft.kind === 'stream'
        ? input.validStreamIds.has(draft.id)
        : input.validDemoIds.has(draft.id);
    if (keep) continue;
    const target = draft.kind === 'short' || draft.kind === 'summary' ? storages.session : storages.local;
    if (!target) continue;
    try {
      target.removeItem(draft.storageKey);
      removed.push(draft.storageKey);
    } catch {
      continue;
    }
  }

  return removed;
}
