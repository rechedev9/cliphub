'use client';

import type { ReactNode } from 'react';
import { customHudLabel } from '@/lib/custom-hud';
import type { FullDemoOptions } from '@/lib/full-demo-plan';
import { hudPreviewUrl } from '@/lib/hud-themes';
import { featuredHudLooks, hudLookOf, sameHudLook, type HudLook } from '@/lib/produce/full-demo-hud-choice';
import type { FullDemoHudChoice } from '@/hooks/use-full-demo-hud-choice';
import { Surface } from '@/components/ds/surface';
import { DesignSelector, SafeCoverImage } from './design-selector';
import { PreviewBackdrop } from './full-demo-hud';
import { NativeHudArt } from './full-demo-native-hud';

const NATIVE = 'native';
const SCOREBOARD_FRAME = 'absolute top-0 left-1/2 block aspect-video w-[300%] -translate-x-1/2';

export function FullDemoHudThumbnails({
  options,
  map,
  hud,
  disabled,
}: {
  options: FullDemoOptions;
  map: string;
  hud: FullDemoHudChoice;
  disabled: boolean;
}): ReactNode {
  const current = hudLookOf(options);
  const looks = new Map(featuredHudLooks(hud.own).map((look, index) => [`${look.theme ?? NATIVE}-${index}`, look]));
  return (
    <Surface level="z2" radius="card" className="p-4">
      <DesignSelector
        label="¿Qué HUD quieres?"
        shape="scoreboard"
        disabled={disabled}
        backdrop={<PreviewBackdrop map={map} />}
        items={[...looks].map(([id, look]) => ({
          id,
          label: look.style?.name ?? customHudLabel(look.theme ?? undefined),
          image: hudImage(look),
          selected: sameHudLook(look, current),
        }))}
        artwork={(item) => (
          <span aria-hidden className={SCOREBOARD_FRAME}>
            {looks.get(item.id)?.theme === null ? <NativeHudArt /> : <SafeCoverImage src={item.image} loading="eager" />}
          </span>
        )}
        onSelect={(id) => {
          const look = looks.get(id);
          if (look) hud.choose(look);
        }}
      />
    </Surface>
  );
}

function hudImage({ theme, style }: HudLook): string {
  if (theme === null) return '';
  return style ? hudPreviewUrl({ base: theme, style }) : `/hud/${theme}.webp`;
}
