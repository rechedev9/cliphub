import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../api/index.ts';
import {
  clearSteamAccount,
  loadSteamAccount,
  saveSteamAccount,
  syncSteamMatches,
  type SteamAccountInput,
  type SteamAccountResult,
} from '../api/steam-account.ts';
import {
  importShareCode,
  type SteamImportCredentials,
  type SteamImportResult,
} from '../api/steam-import.ts';
import type { CaptureReadiness } from '../api/types.ts';
import {
  attachVoiceRecording,
  deleteVoiceRecording,
  getVoicePlugin,
  listVoiceRecordings,
  setupVoicePlugin,
  type VoicePluginStatus,
  type VoiceRecording,
} from '../api/voice-plugin.ts';
import { getBrandKit, saveBrandKit, uploadBrandImage, type BrandImage, type BrandKit } from '../brand-kit.ts';
import {
  getDesktopSettingsBridge,
  dataFolderError,
  parseAssistantAccess,
  readDataFolder,
  parseStartupSettings,
  type StudioAppInfo,
  type StudioAssistantAccess,
  type StudioAssistantUpdate,
  type StudioDataFolder,
  type StudioPlaybackInfo,
  type StudioStartupSettings,
  type StudioStartupUpdate,
  type StudioTelemetryStatus,
  type StudioTelemetryUpdate,
} from '../desktop-settings.ts';
import { currentEdition } from '../edition-routes.ts';
import { studioQueryKeys } from './query-keys.ts';

function isDesktop(): boolean {
  return currentEdition() === 'desktop';
}

export function useCaptureReadiness(options?: { readonly enabled?: boolean }) {
  return useQuery<CaptureReadiness>({
    queryKey: studioQueryKeys.status.captureReadiness,
    queryFn: () => api.getCaptureReadiness(),
    enabled: isDesktop() && (options?.enabled ?? true),
    staleTime: 30_000,
  });
}

export function useSteamAccount(options?: { readonly enabled?: boolean }) {
  return useQuery<SteamAccountResult>({
    queryKey: studioQueryKeys.settings.steamAccount,
    queryFn: () => loadSteamAccount(),
    enabled: isDesktop() && (options?.enabled ?? true),
  });
}

export function useSaveSteamAccountMutation() {
  const queryClient = useQueryClient();
  return useMutation<SteamAccountResult, unknown, SteamAccountInput>({
    mutationFn: (input) => saveSteamAccount(input),
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: studioQueryKeys.settings.steamAccount }),
        queryClient.invalidateQueries({ queryKey: studioQueryKeys.status.captureReadiness }),
      ]);
    },
  });
}

export function useClearSteamAccountMutation() {
  const queryClient = useQueryClient();
  return useMutation<SteamAccountResult, unknown, void>({
    mutationFn: () => clearSteamAccount(),
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: studioQueryKeys.settings.steamAccount }),
        queryClient.invalidateQueries({ queryKey: studioQueryKeys.status.captureReadiness }),
      ]);
    },
  });
}

export function useSyncSteamMatchesMutation() {
  const queryClient = useQueryClient();
  return useMutation<SteamAccountResult, unknown, void>({
    mutationFn: () => syncSteamMatches(),
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: studioQueryKeys.settings.steamAccount }),
        queryClient.invalidateQueries({ queryKey: studioQueryKeys.demos.list }),
      ]);
    },
  });
}

export function useImportShareCodeMutation() {
  const queryClient = useQueryClient();
  return useMutation<SteamImportResult, unknown, { code: string; credentials?: SteamImportCredentials }>({
    mutationFn: ({ code, credentials }) => importShareCode(code, credentials),
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: studioQueryKeys.demos.list }),
        queryClient.invalidateQueries({ queryKey: studioQueryKeys.jobs.seriesList }),
        queryClient.invalidateQueries({ queryKey: studioQueryKeys.activity }),
      ]);
    },
  });
}

export function useBrandKit(options?: { readonly enabled?: boolean }) {
  return useQuery<BrandKit>({
    queryKey: studioQueryKeys.settings.brandKit,
    queryFn: ({ signal }) => getBrandKit(signal),
    enabled: isDesktop() && (options?.enabled ?? true),
    staleTime: 60_000,
  });
}

export function useSaveBrandKitMutation() {
  const queryClient = useQueryClient();
  return useMutation<BrandKit, unknown, BrandKit>({
    mutationFn: (kit) => saveBrandKit(kit),
    onSuccess: (kit) => {
      queryClient.setQueryData(studioQueryKeys.settings.brandKit, kit);
    },
  });
}

export function useUploadBrandImageMutation() {
  const queryClient = useQueryClient();
  return useMutation<BrandImage, unknown, { file: File; signal?: AbortSignal }>({
    mutationFn: ({ file, signal }) => uploadBrandImage(file, signal),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: studioQueryKeys.settings.brandKit });
    },
  });
}

export function useVoicePlugin(options?: { readonly enabled?: boolean }) {
  return useQuery<VoicePluginStatus>({
    queryKey: studioQueryKeys.settings.voicePlugin,
    queryFn: () => getVoicePlugin(),
    enabled: isDesktop() && (options?.enabled ?? true),
  });
}

export function useSetupVoicePluginMutation() {
  const queryClient = useQueryClient();
  return useMutation<VoicePluginStatus, unknown, void>({
    mutationFn: () => setupVoicePlugin(),
    onSuccess: (status) => {
      queryClient.setQueryData(studioQueryKeys.settings.voicePlugin, status);
    },
  });
}

export function useVoiceRecordings(options?: { readonly enabled?: boolean }) {
  return useQuery<{ recordings: VoiceRecording[] }>({
    queryKey: studioQueryKeys.settings.voiceRecordings,
    queryFn: () => listVoiceRecordings(),
    enabled: isDesktop() && (options?.enabled ?? true),
  });
}

export function useAttachVoiceRecordingMutation() {
  const queryClient = useQueryClient();
  return useMutation<VoiceRecording, unknown, { id: string; matchId: string }>({
    mutationFn: (target) => attachVoiceRecording(target),
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: studioQueryKeys.settings.voiceRecordings }),
        queryClient.invalidateQueries({ queryKey: studioQueryKeys.settings.voicePlugin }),
      ]);
    },
  });
}

export function useDeleteVoiceRecordingMutation() {
  const queryClient = useQueryClient();
  return useMutation<void, unknown, string>({
    mutationFn: (id) => deleteVoiceRecording(id),
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: studioQueryKeys.settings.voiceRecordings }),
        queryClient.invalidateQueries({ queryKey: studioQueryKeys.settings.voicePlugin }),
      ]);
    },
  });
}

export function useDesktopAppInfo(options?: { readonly enabled?: boolean }) {
  const bridge = getDesktopSettingsBridge();
  return useQuery<StudioAppInfo | null>({
    queryKey: studioQueryKeys.settings.desktopAppInfo,
    queryFn: () => (bridge ? bridge.getAppInfo() : Promise.resolve(null)),
    enabled: isDesktop() && bridge !== null && (options?.enabled ?? true),
    staleTime: 10 * 60 * 1000,
  });
}

export function useDesktopPlaybackInfo(options?: { readonly enabled?: boolean }) {
  const bridge = getDesktopSettingsBridge();
  return useQuery<StudioPlaybackInfo | null>({
    queryKey: studioQueryKeys.settings.desktopPlayback,
    queryFn: () => (bridge?.getPlaybackInfo ? bridge.getPlaybackInfo() : Promise.resolve(null)),
    enabled: isDesktop() && bridge?.getPlaybackInfo !== undefined && (options?.enabled ?? true),
    staleTime: 60_000,
  });
}

export function useDesktopTelemetry(options?: { readonly enabled?: boolean }) {
  const bridge = getDesktopSettingsBridge();
  return useQuery<StudioTelemetryStatus | null>({
    queryKey: studioQueryKeys.settings.desktopTelemetry,
    queryFn: () => (bridge ? bridge.getTelemetry() : Promise.resolve(null)),
    enabled: isDesktop() && bridge !== null && (options?.enabled ?? true),
  });
}

export function useUpdateDesktopTelemetryMutation() {
  const queryClient = useQueryClient();
  return useMutation<StudioTelemetryStatus | null, unknown, StudioTelemetryUpdate>({
    mutationFn: async (update) => {
      const bridge = getDesktopSettingsBridge();
      if (!bridge) return null;
      return bridge.updateTelemetry(update);
    },
    onSuccess: (status) => {
      if (status !== null) {
        queryClient.setQueryData(studioQueryKeys.settings.desktopTelemetry, status);
      }
    },
  });
}

export function useDesktopAssistantAccess(options?: { readonly enabled?: boolean }) {
  const bridge = getDesktopSettingsBridge();
  return useQuery<StudioAssistantAccess | null>({
    queryKey: studioQueryKeys.settings.desktopAssistant,
    queryFn: async () => {
      if (!bridge?.getAssistantAccess) return null;
      return parseAssistantAccess(await bridge.getAssistantAccess());
    },
    enabled: isDesktop() && bridge?.getAssistantAccess !== undefined && (options?.enabled ?? true),
  });
}

export function useUpdateDesktopAssistantAccessMutation() {
  const queryClient = useQueryClient();
  return useMutation<StudioAssistantAccess | null, unknown, StudioAssistantUpdate>({
    mutationFn: async (update) => {
      const bridge = getDesktopSettingsBridge();
      if (!bridge?.updateAssistantAccess) return null;
      return parseAssistantAccess(await bridge.updateAssistantAccess(update));
    },
    onSuccess: (access) => {
      if (access !== null) {
        queryClient.setQueryData(studioQueryKeys.settings.desktopAssistant, access);
      }
    },
  });
}

export function useInstallTeamSpeakPluginMutation() {
  return useMutation<unknown, unknown, void>({
    mutationFn: async () => {
      const bridge = getDesktopSettingsBridge();
      if (!bridge?.installTeamSpeakPlugin) return null;
      return bridge.installTeamSpeakPlugin();
    },
  });
}

export function useDesktopDataFolder() {
  const bridge = getDesktopSettingsBridge();
  return useQuery<StudioDataFolder | null>({
    queryKey: studioQueryKeys.settings.desktopDataFolder,
    queryFn: async () => {
      if (!bridge?.getDataFolder) return null;
      return readDataFolder(await bridge.getDataFolder());
    },
    enabled: isDesktop() && bridge?.getDataFolder !== undefined,
    retry: false,
  });
}

export function useChangeDesktopDataFolderMutation() {
  const queryClient = useQueryClient();
  return useMutation<string | null, unknown, 'choose' | 'delete-original'>({
    mutationFn: async (action) => {
      const bridge = getDesktopSettingsBridge();
      const run = action === 'choose' ? bridge?.chooseDataFolder : bridge?.deleteDataFolderOriginal;
      return dataFolderError(await run?.());
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: studioQueryKeys.settings.desktopDataFolder });
    },
  });
}

export function useDesktopStartupSettings(options?: { readonly enabled?: boolean }) {
  const bridge = getDesktopSettingsBridge();
  return useQuery<StudioStartupSettings | null>({
    queryKey: studioQueryKeys.settings.desktopStartup,
    queryFn: async () => {
      if (!bridge?.getStartupSettings) return null;
      return parseStartupSettings(await bridge.getStartupSettings());
    },
    enabled: isDesktop() && bridge?.getStartupSettings !== undefined && (options?.enabled ?? true),
  });
}

export function useUpdateDesktopStartupSettingsMutation() {
  const queryClient = useQueryClient();
  return useMutation<StudioStartupSettings | null, unknown, StudioStartupUpdate>({
    mutationFn: async (update) => {
      const bridge = getDesktopSettingsBridge();
      if (!bridge?.updateStartupSettings) return null;
      return parseStartupSettings(await bridge.updateStartupSettings(update));
    },
    onSuccess: (settings) => {
      if (settings !== null) {
        queryClient.setQueryData(studioQueryKeys.settings.desktopStartup, settings);
      }
    },
  });
}
