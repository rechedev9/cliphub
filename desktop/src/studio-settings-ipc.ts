export const STUDIO_SETTINGS_CHANNEL = 'cliphub:studio-settings';

export const STUDIO_SETTINGS_ACTION = {
  language: 'set-language',
  appInfo: 'app-info',
  releaseNotesSeen: 'release-notes-seen',
  playbackInfo: 'playback-info',
  telemetryStatus: 'telemetry-status',
  telemetryUpdate: 'telemetry-update',
  assistantStatus: 'assistant-status',
  assistantUpdate: 'assistant-update',
  startupStatus: 'startup-status',
  startupUpdate: 'startup-update',
  teamspeakPluginInstall: 'teamspeak-plugin-install',
  dataFolderStatus: 'data-folder-status',
  dataFolderChoose: 'data-folder-choose',
  dataFolderDeleteOriginal: 'data-folder-delete-original',
  captureFix: 'capture-fix',
} as const;

export type CaptureFix = 'locate-cs2' | 'open-steam' | 'restart-studio';

function isCaptureFix(value: unknown): value is CaptureFix {
  return value === 'locate-cs2' || value === 'open-steam' || value === 'restart-studio';
}

export function isLanguage(value: unknown): value is 'es' | 'en' | 'ru' | 'pt' {
  return value === 'es' || value === 'en' || value === 'ru' || value === 'pt';
}

export type StudioSettingsRequest =
  | { action: typeof STUDIO_SETTINGS_ACTION.language; language: 'es' | 'en' | 'ru' | 'pt' }
  | { action: typeof STUDIO_SETTINGS_ACTION.appInfo }
  | { action: typeof STUDIO_SETTINGS_ACTION.releaseNotesSeen }
  | { action: typeof STUDIO_SETTINGS_ACTION.playbackInfo }
  | { action: typeof STUDIO_SETTINGS_ACTION.telemetryStatus }
  | {
    action: typeof STUDIO_SETTINGS_ACTION.telemetryUpdate;
    enabled?: boolean;
    usageEnabled?: boolean;
  }
  | { action: typeof STUDIO_SETTINGS_ACTION.assistantStatus }
  | {
    action: typeof STUDIO_SETTINGS_ACTION.assistantUpdate;
    enabled: boolean;
    autoApproveStarts?: boolean;
    autoApproveDeletes?: boolean;
  }
  | { action: typeof STUDIO_SETTINGS_ACTION.startupStatus }
  | {
    action: typeof STUDIO_SETTINGS_ACTION.startupUpdate;
    closeToTray?: boolean;
    launchAtLogin?: boolean;
    notificationsEnabled?: boolean;
  }
  | { action: typeof STUDIO_SETTINGS_ACTION.teamspeakPluginInstall }
  | { action: typeof STUDIO_SETTINGS_ACTION.dataFolderStatus }
  | { action: typeof STUDIO_SETTINGS_ACTION.dataFolderChoose }
  | { action: typeof STUDIO_SETTINGS_ACTION.dataFolderDeleteOriginal }
  | { action: typeof STUDIO_SETTINGS_ACTION.captureFix; fix: CaptureFix };

export interface TrustedSettingsSenderInput {
  expectedOrigin: string | null;
  expectedWebContentsID: number | null;
  isMainFrame: boolean;
  senderURL: string;
  senderWebContentsID: number;
}

/** Parses the only messages accepted from the sandboxed preload bridge. */
export function parseStudioSettingsRequest(value: unknown): StudioSettingsRequest {
  if (!isRecord(value) || !Object.hasOwn(value, 'action') || typeof value.action !== 'string') {
    throw new Error('invalid Studio settings request');
  }
  const action = value.action;
  if (action === STUDIO_SETTINGS_ACTION.language && isLanguage(value.language)) {
    requireExactKeys(value, ['action', 'language']);
    return { action, language: value.language };
  }
  if (action === STUDIO_SETTINGS_ACTION.captureFix && isCaptureFix(value.fix)) {
    requireExactKeys(value, ['action', 'fix']);
    return { action, fix: value.fix };
  }
  if (action === STUDIO_SETTINGS_ACTION.appInfo
    || action === STUDIO_SETTINGS_ACTION.releaseNotesSeen
    || action === STUDIO_SETTINGS_ACTION.playbackInfo
    || action === STUDIO_SETTINGS_ACTION.telemetryStatus
    || action === STUDIO_SETTINGS_ACTION.assistantStatus
    || action === STUDIO_SETTINGS_ACTION.startupStatus
    || action === STUDIO_SETTINGS_ACTION.teamspeakPluginInstall
    || action === STUDIO_SETTINGS_ACTION.dataFolderStatus
    || action === STUDIO_SETTINGS_ACTION.dataFolderChoose
    || action === STUDIO_SETTINGS_ACTION.dataFolderDeleteOriginal) {
    requireExactKeys(value, ['action']);
    return { action };
  }
  if (action === STUDIO_SETTINGS_ACTION.telemetryUpdate) {
    const enabled = optionalFlag(value, 'enabled');
    const usageEnabled = optionalFlag(value, 'usageEnabled');
    if (enabled === undefined && usageEnabled === undefined) {
      throw new Error('invalid Studio settings request');
    }
    const request = {
      action,
      ...(enabled === undefined ? {} : { enabled }),
      ...(usageEnabled === undefined ? {} : { usageEnabled }),
    };
    requireExactKeys(value, Object.keys(request));
    return request;
  }
  if (action === STUDIO_SETTINGS_ACTION.assistantUpdate && typeof value.enabled === 'boolean') {
    const autoApproveStarts = optionalFlag(value, 'autoApproveStarts');
    const autoApproveDeletes = optionalFlag(value, 'autoApproveDeletes');
    const request = {
      action,
      enabled: value.enabled,
      ...(autoApproveStarts === undefined ? {} : { autoApproveStarts }),
      ...(autoApproveDeletes === undefined ? {} : { autoApproveDeletes }),
    };
    requireExactKeys(value, Object.keys(request));
    return request;
  }
  if (action === STUDIO_SETTINGS_ACTION.startupUpdate) {
    const closeToTray = optionalFlag(value, 'closeToTray');
    const launchAtLogin = optionalFlag(value, 'launchAtLogin');
    const notificationsEnabled = optionalFlag(value, 'notificationsEnabled');
    if (closeToTray === undefined && launchAtLogin === undefined && notificationsEnabled === undefined) {
      throw new Error('invalid Studio settings request');
    }
    const request = {
      action,
      ...(closeToTray === undefined ? {} : { closeToTray }),
      ...(launchAtLogin === undefined ? {} : { launchAtLogin }),
      ...(notificationsEnabled === undefined ? {} : { notificationsEnabled }),
    };
    requireExactKeys(value, Object.keys(request));
    return request;
  }
  throw new Error('invalid Studio settings request');
}

/** Accepts IPC only from the active Studio page's top frame and exact web origin. */
export function isTrustedSettingsSender(input: TrustedSettingsSenderInput): boolean {
  if (input.expectedOrigin === null
    || input.expectedWebContentsID === null
    || input.senderWebContentsID !== input.expectedWebContentsID
    || !input.isMainFrame) return false;
  try {
    return new URL(input.senderURL).origin === input.expectedOrigin;
  } catch {
    return false;
  }
}

function optionalFlag(value: Record<string, unknown>, key: string): boolean | undefined {
  if (!Object.hasOwn(value, key)) return undefined;
  const flag = value[key];
  if (typeof flag !== 'boolean') throw new Error('invalid Studio settings request');
  return flag;
}

function requireExactKeys(value: Record<string, unknown>, expected: string[]): void {
  const keys = Object.keys(value).sort();
  const wanted = [...expected].sort();
  if (keys.length !== wanted.length || keys.some((key, index) => key !== wanted[index])) {
    throw new Error('invalid Studio settings request');
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
