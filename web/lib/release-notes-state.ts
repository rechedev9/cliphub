import type { ReleaseNoteEntry } from './release-notes.ts';

let current: readonly ReleaseNoteEntry[] | null = null;
const listeners = new Set<() => void>();

function set(next: readonly ReleaseNoteEntry[] | null): void {
  current = next;
  for (const listener of listeners) listener();
}

export function subscribeToReleaseNotes(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function releaseNotesSnapshot(): readonly ReleaseNoteEntry[] | null {
  return current;
}

export function serverReleaseNotesSnapshot(): null {
  return null;
}

export function openReleaseNotes(entries: readonly ReleaseNoteEntry[]): void {
  set(entries);
}

export function closeReleaseNotes(): void {
  set(null);
}
