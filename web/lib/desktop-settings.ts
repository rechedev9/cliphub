/**
 * Narrow bridge exposed only by the SocialPro Studio Electron preload.
 *
 * The browser UI deliberately has no HTTP fallback for these operations: they
 * are answered by the desktop main process, so a plain browser must render the
 * desktop-only state instead of reaching for the orchestrator.
 */

export type StudioAppInfo = {
  releaseNotesSeen?: string | null;
  version: string;
  build: string;
  electronVersion: string;
  chromiumVersion: string;
  /** The two-letter country of the Windows region setting; absent from an older desktop process. */
  localeCountry?: string;
  language?: string;
};

export type StudioTelemetryStatus = {
  available: boolean;
  enabled: boolean;
  usageEnabled?: boolean;
  noticeAcknowledged: boolean;
  supportCode: string;
  retentionDays: 30;
  performanceSamplePercent: 10;
  logDelivery?: {
    pendingBytes: number;
    pendingFiles: number;
    lastAcknowledgedAt: string | null;
    lastError: string | null;
    droppedRecords: number;
    rejectedRecords: number;
  };
};

export type StudioTelemetryUpdate = boolean | {
  enabled?: boolean;
  usageEnabled?: boolean;
};

export type StudioPlaybackInfo =
  | { available: false; state: 'initializing' }
  | {
    available: true;
    state: 'ready';
    electronVersion: string;
    chromiumVersion: string;
    hardwareAcceleration: 'enabled' | 'disabled';
    videoDecode: 'hardware-accelerated' | 'software-only' | 'unavailable' | 'unknown';
    scope: 'global';
  };

export type StudioAssistantAccess = {
  enabled: boolean;
  autoApproveStarts: boolean;
  autoApproveDeletes: boolean;
  /** Absolute path of the stable zv-mcp copy under userData that an assistant launches. */
  mcpPath: string;
  mcpCompact: boolean;
};

export type StudioAssistantUpdate = {
  enabled: boolean;
  autoApproveStarts?: boolean;
  autoApproveDeletes?: boolean;
};

export type StudioStartupSettings = {
  closeToTray: boolean;
  launchAtLogin: boolean;
  notificationsEnabled: boolean;
};

export type StudioStartupUpdate = {
  closeToTray?: boolean;
  launchAtLogin?: boolean;
  notificationsEnabled?: boolean;
};

export type StudioDataFolder = {
  folder: string;
  sizeBytes: number;
  original: { folder: string; sizeBytes: number } | null;
};

export interface DesktopSettingsBridge {
  setLanguage?(language: string): Promise<unknown>;
  getAppInfo(): Promise<StudioAppInfo>;
  markReleaseNotesSeen?(): Promise<unknown>;
  /** Optional so a current UI can still use settings exposed by an older preload. */
  getPlaybackInfo?(): Promise<StudioPlaybackInfo>;
  getTelemetry(): Promise<StudioTelemetryStatus>;
  updateTelemetry(update: StudioTelemetryUpdate): Promise<StudioTelemetryStatus>;
  /** Optional so a current UI can still use settings exposed by an older preload. */
  getAssistantAccess?(): Promise<unknown>;
  updateAssistantAccess?(update: StudioAssistantUpdate): Promise<unknown>;
  /** Opens the bundled .ts3_plugin package with TeamSpeak 3; optional for an older preload. */
  installTeamSpeakPlugin?(): Promise<unknown>;
  getDataFolder?(): Promise<unknown>;
  chooseDataFolder?(): Promise<unknown>;
  deleteDataFolderOriginal?(): Promise<unknown>;
  fixCapture?(fix: 'locate-cs2' | 'open-steam' | 'restart-studio'): Promise<unknown>;
  getStartupSettings?(): Promise<unknown>;
  updateStartupSettings?(update: StudioStartupUpdate): Promise<unknown>;
}

export function parseStartupSettings(value: unknown): StudioStartupSettings | null {
  if (!isRecord(value)) return null;
  if (typeof value.closeToTray !== 'boolean'
    || typeof value.launchAtLogin !== 'boolean'
    || typeof value.notificationsEnabled !== 'boolean') {
    return null;
  }
  return {
    closeToTray: value.closeToTray,
    launchAtLogin: value.launchAtLogin,
    notificationsEnabled: value.notificationsEnabled,
  };
}

export function parseDataFolder(value: unknown): StudioDataFolder | null {
  if (!isRecord(value) || value.ok !== true || typeof value.folder !== 'string' || typeof value.sizeBytes !== 'number') {
    return null;
  }
  const { original } = value;
  return {
    folder: value.folder,
    sizeBytes: value.sizeBytes,
    original: isRecord(original) && typeof original.folder === 'string' && typeof original.sizeBytes === 'number'
      ? { folder: original.folder, sizeBytes: original.sizeBytes }
      : null,
  };
}

export function readDataFolder(value: unknown): StudioDataFolder {
  const folder = parseDataFolder(value);
  if (folder !== null) return folder;
  if (isRecord(value) && typeof value.error === 'string' && value.error !== '') throw new Error(value.error);
  throw new Error('No se pudo leer la carpeta de datos.');
}

export function dataFolderError(value: unknown): string | null {
  if (isRecord(value) && value.ok === true) return null;
  if (isRecord(value) && typeof value.error === 'string' && value.error !== '') return value.error;
  return 'No se pudo cambiar la carpeta de datos.';
}

/** Narrows an assistant-access reply; the main process answers a failure with another shape. */
export function parseAssistantAccess(value: unknown): StudioAssistantAccess | null {
  if (!isRecord(value) || typeof value.enabled !== 'boolean') return null;
  if (typeof value.mcpPath !== 'string' || value.mcpPath === '') return null;
  return {
    enabled: value.enabled,
    autoApproveStarts: value.autoApproveStarts === true,
    autoApproveDeletes: value.autoApproveDeletes === true,
    mcpPath: value.mcpPath,
    mcpCompact: value.mcpCompact === true,
  };
}

/** Narrows the install reply to the error to show, or null when TeamSpeak opened the package. */
export function teamSpeakInstallError(value: unknown): string | null {
  if (isRecord(value) && value.ok === true) return null;
  if (isRecord(value) && typeof value.error === 'string' && value.error !== '') return value.error;
  return 'No se pudo abrir el plugin de TeamSpeak.';
}

/** The Claude Desktop config block that registers the bundled server. */
export function claudeDesktopConfigSnippet({ mcpPath, mcpCompact }: Pick<StudioAssistantAccess, 'mcpPath' | 'mcpCompact'>): string {
  const server = { command: mcpPath, args: mcpCompact ? ['--compact'] : undefined };
  return JSON.stringify({ mcpServers: { 'cliphub-studio': server } }, null, 2);
}

/** The Claude Code command that registers the bundled server. */
export function claudeCodeCommand({ mcpPath, mcpCompact }: Pick<StudioAssistantAccess, 'mcpPath' | 'mcpCompact'>): string {
  return `claude mcp add cliphub-studio -- "${mcpPath}"${mcpCompact ? ' --compact' : ''}`;
}

/**
 * Returns the preload bridge when running inside SocialPro Studio. A normal
 * browser (including frontend-only development) receives null and must render
 * the desktop-only state instead of attempting a network fallback.
 */
export function getDesktopSettingsBridge(scope: unknown = globalThis): DesktopSettingsBridge | null {
  if (!isRecord(scope)) return null;
  const candidate = scope.cliphubSettings;
  return isDesktopSettingsBridge(candidate) ? candidate : null;
}

function isDesktopSettingsBridge(value: unknown): value is DesktopSettingsBridge {
  if (!isRecord(value)) return false;
  return (value.setLanguage === undefined || typeof value.setLanguage === 'function')
    && typeof value.getAppInfo === 'function'
    && (value.markReleaseNotesSeen === undefined || typeof value.markReleaseNotesSeen === 'function')
    && (value.getPlaybackInfo === undefined || typeof value.getPlaybackInfo === 'function')
    && typeof value.getTelemetry === 'function'
    && typeof value.updateTelemetry === 'function'
    && (value.getAssistantAccess === undefined || typeof value.getAssistantAccess === 'function')
    && (value.updateAssistantAccess === undefined || typeof value.updateAssistantAccess === 'function')
    && (value.installTeamSpeakPlugin === undefined || typeof value.installTeamSpeakPlugin === 'function')
    && (value.getDataFolder === undefined || typeof value.getDataFolder === 'function')
    && (value.chooseDataFolder === undefined || typeof value.chooseDataFolder === 'function')
    && (value.deleteDataFolderOriginal === undefined || typeof value.deleteDataFolderOriginal === 'function')
    && (value.fixCapture === undefined || typeof value.fixCapture === 'function')
    && (value.getStartupSettings === undefined || typeof value.getStartupSettings === 'function')
    && (value.updateStartupSettings === undefined || typeof value.updateStartupSettings === 'function');
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}
