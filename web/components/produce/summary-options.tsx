'use client';

import type { ReactNode } from 'react';
import { PRE_ROLL_CHOICES, type CaptureHud, type PreRollSeconds } from '@/lib/api/types';
import { SUMMARY_STYLES } from '@/lib/produce/summary-style';
import { SegmentedControl } from '@/components/ds/segmented-control';
import { Select } from '@/components/ds/select';

type PreRollPickerProps = {
  value: PreRollSeconds;
  disabled: boolean;
  tone?: 'short' | 'full' | 'stream' | 'summary';
  onChange: (seconds: PreRollSeconds) => void;
};

export function PreRollPicker({ value, disabled, onChange }: PreRollPickerProps): ReactNode {
  return (
    <div className="flex flex-col gap-2">
      <SegmentedControl
        aria-label="Antes de cada kill"
        size="sm"
        value={String(value)}
        onValueChange={(next) => {
          const picked = PRE_ROLL_CHOICES.find((seconds) => String(seconds) === next);
          if (picked !== undefined) onChange(picked);
        }}
        options={PRE_ROLL_CHOICES.map((seconds) => ({
          value: String(seconds),
          label: `${seconds} s`,
          disabled,
        }))}
        className="w-fit"
      />
      <p className="text-xs leading-relaxed text-(--sp-ink-2)">
        Segundos de juego antes de la primera kill de cada jugada. Las kills seguidas van en la misma jugada.
      </p>
    </div>
  );
}

type SummaryStylePickerProps = {
  value: CaptureHud;
  disabled: boolean;
  onChange: (hud: CaptureHud) => void;
};

export function SummaryStylePicker({ value, disabled, onChange }: SummaryStylePickerProps): ReactNode {
  const chosen = SUMMARY_STYLES.find((style) => style.hud === value) ?? SUMMARY_STYLES[0];
  return (
    <div className="flex flex-col gap-2">
      <Select
        aria-label="Estilo"
        value={chosen.hud}
        disabled={disabled}
        onChange={(event) =>
          onChange(SUMMARY_STYLES.find((style) => style.hud === event.target.value)?.hud ?? 'gameplay')
        }
      >
        {SUMMARY_STYLES.map((style) => (
          <option key={style.hud} value={style.hud}>
            {style.label}
          </option>
        ))}
      </Select>
      <p className="text-xs leading-relaxed text-(--sp-ink-2)">{chosen.description}</p>
    </div>
  );
}
