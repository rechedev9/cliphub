import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import test from 'node:test';
import {
  DesktopStartupSettingsStore,
  defaultDesktopStartupSettings,
  handleStartupSettingsAction,
} from './startup-settings.ts';

function tempSettingsPath(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cliphub-startup-'));
  return path.join(dir, 'desktop-startup.json');
}

test('DesktopStartupSettingsStore defaults, persists updates, and syncs login item', () => {
  const filePath = tempSettingsPath();
  const applied: boolean[] = [];
  const store = new DesktopStartupSettingsStore({
    filePath,
    applyLaunchAtLogin: (open) => {
      applied.push(open);
    },
  });

  assert.deepEqual(store.get(), defaultDesktopStartupSettings());

  store.syncLoginItem();
  assert.deepEqual(applied, [false]);

  const updated = handleStartupSettingsAction(
    { action: 'startup-update', launchAtLogin: true, closeToTray: false },
    store,
  );
  assert.deepEqual(updated, {
    closeToTray: false,
    launchAtLogin: true,
    notificationsEnabled: true,
  });
  assert.deepEqual(applied, [false, true]);

  const reloaded = new DesktopStartupSettingsStore({ filePath });
  assert.deepEqual(reloaded.get(), updated);
});

test('DesktopStartupSettingsStore tolerates login item errors without failing update', () => {
  const filePath = tempSettingsPath();
  const logs: string[] = [];
  const store = new DesktopStartupSettingsStore({
    filePath,
    applyLaunchAtLogin: () => {
      throw new Error('not supported');
    },
    log: (text) => logs.push(text),
  });

  const updated = store.update({ launchAtLogin: true });
  assert.equal(updated.launchAtLogin, true);
  assert.equal(logs.length, 1);
});
