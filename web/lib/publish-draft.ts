export const PUBLISH_DRAFTS_STORAGE_KEY = 'cliphub.publish-drafts.v1';

const MAX_DRAFTS = 30;
const MAX_STORAGE_CHARS = 128 * 1024;

export type EditablePublishDraft = {
  choice: string | undefined;
  title: string;
  description: string;
  tagsText: string;
};

type StoredPublishDraft = {
  revision: string;
  choice?: string;
  title: string;
  description: string;
  tagsText: string;
  savedAt: number;
};

export type PublishDraftStorage = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

export type LoadPublishDraftOptions = {
  videoId: string;
  artifactRevision?: string;
  storage?: PublishDraftStorage | null;
};

export type SavePublishDraftOptions = {
  videoId: string;
  artifactRevision?: string;
  draft: EditablePublishDraft;
  savedAt?: number;
  storage?: PublishDraftStorage | null;
};

export type ClearPublishDraftOptions = {
  videoId: string;
  storage?: PublishDraftStorage | null;
};

function defaultStorage(): PublishDraftStorage | null {
  if (typeof window === 'undefined') return null;
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

function isPlainObject(value: unknown): value is object {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function publishDraftRevision(artifactRevision: string | undefined): string {
  return artifactRevision ?? '';
}

function parseEntry(value: unknown): StoredPublishDraft | null {
  if (!isPlainObject(value)) return null;
  const revision = Reflect.get(value, 'revision');
  const choice = Reflect.get(value, 'choice');
  const title = Reflect.get(value, 'title');
  const description = Reflect.get(value, 'description');
  const tagsText = Reflect.get(value, 'tagsText');
  const savedAt = Reflect.get(value, 'savedAt');
  if (
    typeof revision !== 'string' ||
    (choice !== undefined && typeof choice !== 'string') ||
    typeof title !== 'string' ||
    typeof description !== 'string' ||
    typeof tagsText !== 'string' ||
    typeof savedAt !== 'number' ||
    !Number.isFinite(savedAt)
  ) {
    return null;
  }
  return {
    revision,
    ...(choice !== undefined ? { choice } : {}),
    title,
    description,
    tagsText,
    savedAt,
  };
}

function parseStore(raw: string | null): Map<string, StoredPublishDraft> {
  const entries = new Map<string, StoredPublishDraft>();
  if (raw === null || raw.length > MAX_STORAGE_CHARS) return entries;
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!isPlainObject(parsed)) return entries;
    if (Reflect.get(parsed, 'version') !== 1) return entries;
    const rawEntries = Reflect.get(parsed, 'entries');
    if (!isPlainObject(rawEntries)) return entries;
    const valid: Array<[string, StoredPublishDraft]> = [];
    for (const [videoId, value] of Object.entries(rawEntries)) {
      if (videoId === '' || videoId.length > 256) continue;
      const entry = parseEntry(value);
      if (entry !== null) valid.push([videoId, entry]);
    }
    valid.sort((left, right) => right[1].savedAt - left[1].savedAt);
    for (const [videoId, entry] of valid.slice(0, MAX_DRAFTS)) {
      entries.set(videoId, entry);
    }
    return entries;
  } catch {
    return new Map();
  }
}

function readRaw(storage: PublishDraftStorage): string | null {
  try {
    return storage.getItem(PUBLISH_DRAFTS_STORAGE_KEY);
  } catch {
    return null;
  }
}

function serializeBounded(entries: Map<string, StoredPublishDraft>): string | null {
  const ordered = Array.from(entries.entries())
    .sort((left, right) => right[1].savedAt - left[1].savedAt)
    .slice(0, MAX_DRAFTS);
  while (ordered.length > 0) {
    const serialized = JSON.stringify({ version: 1, entries: Object.fromEntries(ordered) });
    if (serialized.length <= MAX_STORAGE_CHARS) return serialized;
    ordered.pop();
  }
  return null;
}

export function loadPublishDraft(options: LoadPublishDraftOptions): EditablePublishDraft | null {
  const storage = options.storage === undefined ? defaultStorage() : options.storage;
  if (storage === null) return null;
  const entries = parseStore(readRaw(storage));
  const entry = entries.get(options.videoId);
  if (entry === undefined) return null;
  if (entry.revision !== '' && entry.revision !== publishDraftRevision(options.artifactRevision)) return null;
  return {
    choice: entry.choice,
    title: entry.title,
    description: entry.description,
    tagsText: entry.tagsText,
  };
}

export function savePublishDraft(options: SavePublishDraftOptions): void {
  const storage = options.storage === undefined ? defaultStorage() : options.storage;
  if (storage === null || options.videoId === '') return;
  const entries = parseStore(readRaw(storage));
  const nextEntry: StoredPublishDraft = {
    revision: publishDraftRevision(options.artifactRevision),
    ...(options.draft.choice !== undefined ? { choice: options.draft.choice } : {}),
    title: options.draft.title,
    description: options.draft.description,
    tagsText: options.draft.tagsText,
    savedAt: options.savedAt ?? Date.now(),
  };
  entries.set(options.videoId, nextEntry);
  const serialized = serializeBounded(entries);
  if (serialized === null) return;
  try {
    storage.setItem(PUBLISH_DRAFTS_STORAGE_KEY, serialized);
  } catch {
  }
}

export function clearPublishDraft(options: ClearPublishDraftOptions): void {
  const storage = options.storage === undefined ? defaultStorage() : options.storage;
  if (storage === null || options.videoId === '') return;
  const entries = parseStore(readRaw(storage));
  if (!entries.delete(options.videoId)) return;
  try {
    if (entries.size === 0) {
      storage.removeItem(PUBLISH_DRAFTS_STORAGE_KEY);
      return;
    }
    const serialized = serializeBounded(entries);
    if (serialized !== null) {
      storage.setItem(PUBLISH_DRAFTS_STORAGE_KEY, serialized);
    }
  } catch {
  }
}
