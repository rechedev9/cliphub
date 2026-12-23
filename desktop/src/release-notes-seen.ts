import * as fs from 'node:fs';

export function openReleaseNotesSeen(file: string, version: string, usedBefore: boolean): { seen: () => string | null; markSeen: () => boolean } {
  const markSeen = (): boolean => {
    try {
      fs.writeFileSync(file, version);
      return true;
    } catch {
      return false;
    }
  };
  const seen = (): string | null => {
    try {
      return fs.readFileSync(file, 'utf8').trim() || null;
    } catch {
      return null;
    }
  };
  if (!usedBefore && !fs.existsSync(file)) markSeen();
  return { seen, markSeen };
}
