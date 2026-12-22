'use client';

import { useEffect, useRef } from 'react';
import { toast } from 'sonner';
import type { Preset } from '@/lib/api/types';
import { hasShortChannelStyle } from '@/lib/channel-style';
import { applyChannelStyleToShort, shortStyleFromSettings } from '@/lib/produce/channel-style';
import type { ShortSettings } from '@/lib/produce/short-draft';
import { useChannelStyle, useSaveChannelStyleMutation } from '@/lib/studio-query/use-channel-style';
import { useBrandKit } from '@/lib/studio-query/use-settings';
import { useSongs } from '@/lib/studio-query/use-videos';

export function useShortChannelStyle({
  enabled,
  seeded,
  draftLoaded,
  restored,
  userEdited,
  presets,
  settings,
  shapeSettings,
  pickPlays,
  keepSelection,
  updateSettings,
}: {
  enabled: boolean;
  seeded: boolean;
  draftLoaded: boolean;
  restored: boolean;
  userEdited: boolean;
  presets: Preset[] | null;
  settings: ShortSettings;
  shapeSettings: (next: ShortSettings) => ShortSettings;
  pickPlays: (settings: ShortSettings) => string[];
  keepSelection: boolean;
  updateSettings: (
    change: Partial<ShortSettings> | ((value: ShortSettings) => Partial<ShortSettings>),
    userEdit?: boolean,
  ) => void;
}) {
  const channelStyleQuery = useChannelStyle({ enabled });
  const saveChannelStyleMutation = useSaveChannelStyleMutation();
  const songsQuery = useSongs({ enabled });
  const brandKitQuery = useBrandKit({ enabled });
  const appliedDefault = useRef(false);
  const shapeRef = useRef(shapeSettings);
  shapeRef.current = shapeSettings;
  const pickRef = useRef(pickPlays);
  pickRef.current = pickPlays;
  const updateRef = useRef(updateSettings);
  updateRef.current = updateSettings;

  useEffect(() => {
    if (
      !enabled ||
      seeded ||
      !draftLoaded ||
      restored ||
      userEdited ||
      appliedDefault.current ||
      channelStyleQuery.isPending ||
      brandKitQuery.isPending ||
      songsQuery.isPending ||
      presets === null
    ) {
      return;
    }
    appliedDefault.current = true;
    const saved = channelStyleQuery.data;
    if (!saved || !hasShortChannelStyle(saved)) return;
    updateRef.current(
      (current) => {
        const styled = shapeRef.current(
          applyChannelStyleToShort({
            current,
            style: saved,
            presets,
            songs: songsQuery.data ?? [],
            brandKit: brandKitQuery.data,
          }),
        );
        return keepSelection ? styled : { ...styled, selectedIds: pickRef.current(styled) };
      },
      false,
    );
  }, [
    enabled,
    seeded,
    draftLoaded,
    restored,
    userEdited,
    presets,
    channelStyleQuery.isPending,
    channelStyleQuery.data,
    brandKitQuery.isPending,
    brandKitQuery.data,
    songsQuery.isPending,
    songsQuery.data,
    keepSelection,
  ]);

  function applySavedStyle(): void {
    const saved = channelStyleQuery.data;
    if (!saved || !hasShortChannelStyle(saved)) return;
    updateSettings((current) =>
      shapeSettings(
        applyChannelStyleToShort({
          current,
          style: saved,
          presets: presets ?? [],
          songs: songsQuery.data ?? [],
          brandKit: brandKitQuery.data,
        }),
      ),
    );
    toast('Estilo del canal aplicado');
  }

  async function saveCurrentAsStyle(): Promise<void> {
    const current = channelStyleQuery.data;
    const { short, music } = shortStyleFromSettings(settings);
    const useBrandKit =
      Boolean(current?.use_brand_kit) ||
      short.brand_watermark ||
      short.brand_banner ||
      short.subscribe_banner;
    try {
      await saveChannelStyleMutation.mutateAsync({
        ...(current?.full_demo ? { full_demo: current.full_demo } : {}),
        ...(useBrandKit ? { use_brand_kit: true } : {}),
        short,
        music,
      });
      toast('Estilo del canal guardado');
    } catch {
      toast.error('No se pudo guardar el estilo del canal');
    }
  }

  function withDefaultStyle(base: ShortSettings): ShortSettings {
    const saved = channelStyleQuery.data;
    if (!enabled || !saved || !hasShortChannelStyle(saved)) return base;
    const styled = shapeSettings(
      applyChannelStyleToShort({
        current: base,
        style: saved,
        presets: presets ?? [],
        songs: songsQuery.data ?? [],
        brandKit: brandKitQuery.data,
      }),
    );
    return { ...styled, selectedIds: pickPlays(styled) };
  }

  return {
    hasStyle: hasShortChannelStyle(channelStyleQuery.data),
    saving: saveChannelStyleMutation.isPending,
    applySavedStyle,
    saveCurrentAsStyle,
    withDefaultStyle,
  };
}
