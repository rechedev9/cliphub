'use client';

import type { ReactNode } from 'react';
import { LONG_VIDEO_KIND_LABEL } from '@/lib/produce/copy';
import type { LongVideoKind } from '@/lib/produce/long-video-kind';
import { SegmentedControl } from '@/components/ds/segmented-control';

type LongVideoKindSwitchProps = {
  kinds: readonly LongVideoKind[];
  value: LongVideoKind;
  onChange: (kind: LongVideoKind) => void;
};

export function LongVideoKindSwitch({ kinds, value, onChange }: LongVideoKindSwitchProps): ReactNode {
  return (
    <SegmentedControl
      aria-label="Tipo de vídeo"
      size="sm"
      value={value}
      onValueChange={onChange}
      options={kinds.map((kind) => ({
        value: kind,
        label: LONG_VIDEO_KIND_LABEL[kind],
      }))}
    />
  );
}
