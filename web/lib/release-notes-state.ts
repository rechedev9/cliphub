import type { TelemetryNoticeState } from './app-tour-state.ts';
import type { ReleaseNoteEntry } from './release-notes.ts';

export const RELEASE_NOTES_SEEN_KEY = 'cliphub.release-notes.v1';

export interface ReleaseNotesState {
  readonly open: boolean;
  readonly version: string | null;
}

export interface SeenReleaseRead {
  readonly readable: boolean;
  readonly version: string | null;
}

const INITIAL: ReleaseNotesState = { open: false, version: null };

let current: ReleaseNotesState = INITIAL;
const listeners = new Set<() => void>();

function set(next: ReleaseNotesState): void {
  if (next.open === current.open && next.version === current.version) {
    return;
  }
  current = next;
  for (const listener of listeners) listener();
}

export function subscribeToReleaseNotes(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function releaseNotesSnapshot(): ReleaseNotesState {
  return current;
}

export function serverReleaseNotesSnapshot(): ReleaseNotesState {
  return INITIAL;
}

export function openReleaseNotes(version: string | null = null): void {
  set({ open: true, version });
}

export function closeReleaseNotes(): void {
  set({ ...current, open: false });
}

export function selectReleaseNotesVersion(version: string): void {
  set({ ...current, version });
}

export function resetReleaseNotes(): void {
  current = INITIAL;
}

function normalizeVersion(version: string): string {
  return version.trim().replace(/^v/i, '');
}

export function readSeenReleaseVersion(storage: Pick<Storage, 'getItem'> | null): SeenReleaseRead {
  if (storage === null) return { readable: false, version: null };
  try {
    const raw = storage.getItem(RELEASE_NOTES_SEEN_KEY);
    const normalized = raw !== null ? normalizeVersion(raw) : '';
    return { readable: true, version: normalized !== '' ? normalized : null };
  } catch {
    return { readable: false, version: null };
  }
}

export function markReleaseVersionSeen(
  storage: Pick<Storage, 'setItem'> | null,
  version: string,
): void {
  if (storage === null) return;
  const normalized = normalizeVersion(version);
  if (normalized === '') return;
  try {
    storage.setItem(RELEASE_NOTES_SEEN_KEY, normalized);
  } catch {
    return;
  }
}

export function shouldAutoOpenReleaseNotes(input: {
  readonly desktop: boolean;
  readonly telemetryNotice: TelemetryNoticeState;
  readonly currentVersion: string | null;
  readonly seen: SeenReleaseRead;
  readonly entry: Pick<ReleaseNoteEntry, 'version' | 'silent'> | null;
}): boolean {
  if (!input.desktop) return false;
  if (input.telemetryNotice !== 'settled') return false;
  if (!input.seen.readable) return false;
  if (input.currentVersion === null || normalizeVersion(input.currentVersion) === '') return false;
  if (input.entry === null || input.entry.silent === true) return false;
  const seenNormalized = input.seen.version !== null ? normalizeVersion(input.seen.version) : null;
  return seenNormalized !== normalizeVersion(input.entry.version);
}
