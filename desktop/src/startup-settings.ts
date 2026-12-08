import { randomUUID } from 'node:crypto';
import * as fs from 'node:fs';
import * as path from 'node:path';

const STARTUP_SETTINGS_SCHEMA_VERSION = 1;

export interface DesktopStartupSettings {
  closeToTray: boolean;
  launchAtLogin: boolean;
  notificationsEnabled: boolean;
}

export interface DesktopStartupSettingsUpdate {
  closeToTray?: boolean;
  launchAtLogin?: boolean;
  notificationsEnabled?: boolean;
}

interface StoredStartupSettings extends DesktopStartupSettings {
  schemaVersion: typeof STARTUP_SETTINGS_SCHEMA_VERSION;
}

export interface StartupSettingsOptions {
  filePath: string;
  applyLaunchAtLogin?: (openAtLogin: boolean) => void;
  log?: (text: string) => void;
}

export function defaultDesktopStartupSettings(): DesktopStartupSettings {
  return {
    closeToTray: true,
    launchAtLogin: false,
    notificationsEnabled: true,
  };
}

export class DesktopStartupSettingsStore {
  private readonly filePath: string;
  private readonly applyLaunchAtLogin?: (openAtLogin: boolean) => void;
  private readonly log?: (text: string) => void;
  private value: StoredStartupSettings;

  constructor(options: StartupSettingsOptions) {
    this.filePath = options.filePath;
    this.applyLaunchAtLogin = options.applyLaunchAtLogin;
    this.log = options.log;
    this.value = this.load();
  }

  get(): DesktopStartupSettings {
    return {
      closeToTray: this.value.closeToTray,
      launchAtLogin: this.value.launchAtLogin,
      notificationsEnabled: this.value.notificationsEnabled,
    };
  }

  syncLoginItem(): void {
    this.applyLoginSetting(this.value.launchAtLogin);
  }

  update(patch: DesktopStartupSettingsUpdate): DesktopStartupSettings {
    const next: StoredStartupSettings = {
      schemaVersion: STARTUP_SETTINGS_SCHEMA_VERSION,
      closeToTray: patch.closeToTray ?? this.value.closeToTray,
      launchAtLogin: patch.launchAtLogin ?? this.value.launchAtLogin,
      notificationsEnabled: patch.notificationsEnabled ?? this.value.notificationsEnabled,
    };
    this.persist(next);
    this.value = next;
    if (patch.launchAtLogin !== undefined) {
      this.applyLoginSetting(next.launchAtLogin);
    }
    return this.get();
  }

  private applyLoginSetting(openAtLogin: boolean): void {
    if (!this.applyLaunchAtLogin) return;
    try {
      this.applyLaunchAtLogin(openAtLogin);
    } catch (err) {
      this.log?.(`[startup] could not apply login item setting: ${String(err)}\n`);
    }
  }

  private load(): StoredStartupSettings {
    try {
      const parsed: unknown = JSON.parse(fs.readFileSync(this.filePath, 'utf8'));
      if (isStoredStartupSettings(parsed)) return parsed;
    } catch {
    }
    const defaults = defaultDesktopStartupSettings();
    const initial: StoredStartupSettings = {
      schemaVersion: STARTUP_SETTINGS_SCHEMA_VERSION,
      ...defaults,
    };
    try {
      this.persist(initial);
    } catch {
    }
    return initial;
  }

  private persist(value: StoredStartupSettings): void {
    fs.mkdirSync(path.dirname(this.filePath), { recursive: true, mode: 0o700 });
    const tmp = `${this.filePath}.${process.pid}.${randomUUID()}.tmp`;
    fs.writeFileSync(tmp, `${JSON.stringify(value)}\n`, { encoding: 'utf8', mode: 0o600 });
    try {
      fs.renameSync(tmp, this.filePath);
    } catch (error) {
      try {
        fs.rmSync(tmp, { force: true });
      } catch {
      }
      throw error;
    }
  }
}

export function handleStartupSettingsAction(
  request: { action: 'startup-status' } | ({ action: 'startup-update' } & DesktopStartupSettingsUpdate),
  store: DesktopStartupSettingsStore,
): DesktopStartupSettings {
  if (request.action === 'startup-status') {
    return store.get();
  }
  return store.update({
    closeToTray: request.closeToTray,
    launchAtLogin: request.launchAtLogin,
    notificationsEnabled: request.notificationsEnabled,
  });
}

function isStoredStartupSettings(value: unknown): value is StoredStartupSettings {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false;
  return Reflect.get(value, 'schemaVersion') === STARTUP_SETTINGS_SCHEMA_VERSION
    && typeof Reflect.get(value, 'closeToTray') === 'boolean'
    && typeof Reflect.get(value, 'launchAtLogin') === 'boolean'
    && typeof Reflect.get(value, 'notificationsEnabled') === 'boolean';
}
