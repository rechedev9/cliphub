'use client';

import { useState } from 'react';
import { CUSTOM_HUD_THEMES, customHudTheme, type CustomHudTheme } from '@/lib/custom-hud';
import type { FullDemoOptions } from '@/lib/full-demo-plan';
import {
  hudLookOf,
  ownHudLook,
  withHudTheme,
  withNativeHud,
  type HudAside,
  type HudLook,
} from '@/lib/produce/full-demo-hud-choice';

export type FullDemoHudChoice = {
  aside: HudAside;
  selected: CustomHudTheme | undefined;
  own: HudLook | null;
  editingId: string | null;
  setEditingId: (id: string | null) => void;
  choose: (look: HudLook) => void;
};

export function useFullDemoHudChoice({
  options,
  radarAvailable,
  onChange,
}: {
  options: FullDemoOptions | null;
  radarAvailable: boolean;
  onChange: (options: FullDemoOptions) => void;
}): FullDemoHudChoice {
  const [aside, setAside] = useState<HudAside>({});
  const [editingId, setEditingId] = useState<string | null>(null);
  const [own, setOwn] = useState<HudLook | null>(null);
  const current = options ? hudLookOf(options) : null;
  const nextOwn = current ? ownHudLook(own, current) : own;
  if (nextOwn !== own) setOwn(nextOwn);

  function choose(look: HudLook): void {
    if (!options) return;
    if (look.theme !== null) {
      onChange(withHudTheme({ options, look: { ...look, theme: look.theme }, aside, radarAvailable }));
      return;
    }
    if (current?.theme === null) return;
    const native = withNativeHud(options);
    setAside(native.aside);
    onChange(native.options);
  }

  const selected = customHudTheme(current?.theme ?? undefined) ?? customHudTheme(aside.theme) ?? CUSTOM_HUD_THEMES[0];
  return { aside, selected, own: nextOwn, editingId, setEditingId, choose };
}
