import type { DesktopSettingsBridge } from './desktop-settings.ts';
import { unseenReleaseNotes, type ReleaseNoteEntry } from './release-notes.ts';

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

export async function showInstalledReleaseNotes(bridge: Pick<DesktopSettingsBridge, 'getAppInfo'> | null): Promise<void> {
  if (bridge === null) return;
  const { version } = await bridge.getAppInfo();
  const installed = unseenReleaseNotes(version, null);
  if (installed.length > 0) openReleaseNotes(installed);
}
