'use client';

import { useState } from 'react';
import { toast } from 'sonner';
import { hasFullDemoChannelStyle } from '@/lib/channel-style';
import { isCustomHudTheme } from '@/lib/custom-hud';
import type { FullDemoOptions } from '@/lib/full-demo-plan';
import { listHudThemes } from '@/lib/hud-themes';
import { applyChannelStyleToFullDemo, fullDemoStyleFromOptions } from '@/lib/produce/channel-style';
import { useChannelStyle, useSaveChannelStyleMutation } from '@/lib/studio-query/use-channel-style';
import { useBrandKit } from '@/lib/studio-query/use-settings';

export function useFullDemoChannelStyle({
  options,
  radarAvailable,
  onChange,
}: {
  options: FullDemoOptions | null;
  radarAvailable: boolean;
  onChange: (next: FullDemoOptions) => void;
}) {
  const channelStyleQuery = useChannelStyle();
  const saveChannelStyleMutation = useSaveChannelStyleMutation();
  const brandKitQuery = useBrandKit();
  const [applying, setApplying] = useState(false);

  async function applySavedStyle(): Promise<void> {
    const saved = channelStyleQuery.data;
    if (!options || !saved || !hasFullDemoChannelStyle(saved)) return;
    setApplying(true);
    try {
      const hudId = saved.full_demo?.hud_theme_id;
      const needsThemes = Boolean(hudId && hudId !== 'native' && !isCustomHudTheme(hudId));
      const customThemes = needsThemes
        ? await listHudThemes().then((res) => res.themes).catch(() => [])
        : [];
      onChange(
        applyChannelStyleToFullDemo({
          options,
          radarAvailable,
          style: saved,
          customThemes,
          brandKit: brandKitQuery.data,
        }),
      );
      toast('Estilo del canal aplicado');
    } finally {
      setApplying(false);
    }
  }

  async function saveCurrentAsStyle(): Promise<void> {
    if (!options) return;
    const current = channelStyleQuery.data;
    try {
      const customThemes = options.overlays.hud_custom
        ? await listHudThemes().then((res) => res.themes).catch(() => [])
        : [];
      const fullDemo = fullDemoStyleFromOptions(options, customThemes);
      const useBrandKit =
        Boolean(current?.use_brand_kit) ||
        fullDemo.brand_watermark ||
        fullDemo.brand_banner ||
        fullDemo.subscribe_button;
      await saveChannelStyleMutation.mutateAsync({
        ...(current?.short ? { short: current.short } : {}),
        ...(current?.music ? { music: current.music } : {}),
        ...(useBrandKit ? { use_brand_kit: true } : {}),
        full_demo: fullDemo,
      });
      toast('Estilo del canal guardado');
    } catch {
      toast.error('No se pudo guardar el estilo del canal');
    }
  }

  return {
    hasStyle: hasFullDemoChannelStyle(channelStyleQuery.data),
    saving: saveChannelStyleMutation.isPending || applying,
    applySavedStyle,
    saveCurrentAsStyle,
  };
}
