'use client';

import type { ReactNode } from 'react';
import { LONG_VIDEO_KIND_LABEL } from '@/lib/produce/copy';
import { LONG_VIDEO_KIND, type LongVideoKind } from '@/lib/produce/long-video-kind';
import { OptionRow } from '@/components/ds/options-panel';
import { LongVideoKindSwitch } from './long-video-kind-switch';

const KIND_NOTE: Record<LongVideoKind, string> = {
  [LONG_VIDEO_KIND.match]: 'Todas las rondas desde la vista del jugador.',
  [LONG_VIDEO_KIND.summary]: 'Solo las kills del jugador, una detrás de otra.',
  [LONG_VIDEO_KIND.cinematic]: 'Un plan de cámaras de la partida.',
};

export type VideoKindChoice = {
  kinds: readonly LongVideoKind[];
  value: LongVideoKind;
  justChosen: boolean;
  onChange: (kind: LongVideoKind) => void;
};

export function VideoKindOption({
  choice,
  disabled,
  open,
  onOpenChange,
}: {
  choice: VideoKindChoice;
  disabled: boolean;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}): ReactNode {
  return (
    <OptionRow
      label="Vídeo"
      detail={LONG_VIDEO_KIND_LABEL[choice.value]}
      open={open}
      onOpenChange={onOpenChange}
    >
      <fieldset disabled={disabled} className="min-w-0">
        <LongVideoKindSwitch
          kinds={choice.kinds}
          value={choice.value}
          onChange={(kind) => {
            if (kind !== choice.value) choice.onChange(kind);
          }}
        />
      </fieldset>
      <p className="text-xs text-(--sp-ink-2)">{KIND_NOTE[choice.value]}</p>
    </OptionRow>
  );
}
