import * as fs from 'node:fs';
import * as path from 'node:path';

const VERSION_PATTERN = /^\d+\.\d+\.\d+$/;

export function writeInstallMarker(markerPath: string, version: string): void {
  fs.mkdirSync(path.dirname(markerPath), { recursive: true });
  fs.writeFileSync(markerPath, JSON.stringify({ version }));
}

export function removeInstallMarker(markerPath: string): void {
  fs.rmSync(markerPath, { force: true });
}

export function takeInstallMarker(markerPath: string): string | null {
  let text: string;
  try {
    text = fs.readFileSync(markerPath, 'utf8');
  } catch {
    return null;
  }
  removeInstallMarker(markerPath);
  try {
    const parsed: unknown = JSON.parse(text);
    if (typeof parsed !== 'object' || parsed === null || !('version' in parsed)) return null;
    const version = parsed.version;
    return typeof version === 'string' && VERSION_PATTERN.test(version) ? version : null;
  } catch {
    return null;
  }
}
