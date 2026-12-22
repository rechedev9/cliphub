import { screen, type BrowserWindow } from 'electron';
import * as fs from 'node:fs';
import { fitWindowStateToWorkAreas, validateWindowState, type WindowState } from './window-state';

export function loadWindowState(file: string): WindowState {
  const workAreas = screen.getAllDisplays().map((display) => display.workArea);
  try {
    return fitWindowStateToWorkAreas(validateWindowState(JSON.parse(fs.readFileSync(file, 'utf8'))), workAreas);
  } catch {
    return fitWindowStateToWorkAreas(validateWindowState(undefined), workAreas);
  }
}

export function saveWindowBounds(target: { file: string; window: BrowserWindow | null; log: (line: string) => void }): void {
  const { window: win } = target;
  if (win === null) return;
  try {
    const bounds = win.getNormalBounds();
    fs.writeFileSync(target.file, JSON.stringify({ ...bounds, isMaximized: win.isMaximized() }));
  } catch (err) {
    target.log(`[window] could not persist bounds: ${String(err)}\n`);
  }
}
