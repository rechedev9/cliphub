'use client';

import type { ReactNode } from 'react';
import { Crosshair, GitCompareArrows, Minus, Type } from 'lucide-react';
import { HOOK_MODE_LABEL, HOOK_MODES, isHookMode, type EditConfig, type HookMode } from '@/lib/api/types';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';

const CHIP_SPACING = 1.5;

const HOOK_ICON: Record<HookMode, ReactNode> = {
  none: <Minus className="size-4" />,
  best_kill: <Crosshair className="size-4" />,
  text: <Type className="size-4" />,
};

export type HookOptionsProps = {
  value: EditConfig;
  onChange: (next: EditConfig) => void;
  disabled: boolean;
};

export function HookOptions({ value, onChange, disabled }: HookOptionsProps): ReactNode {
  if (value.deathReel) return null;

  const activeVariants = HOOK_MODES.filter((mode) => value.hookVariants?.includes(mode));
  const comparing = !value.separateShorts && activeVariants.length >= 2;
  const singleMode: HookMode = value.hook ?? (value.hookText ? 'text' : 'none');

  const selectSingle = (raw: string): void => {
    if (!isHookMode(raw)) return;
    const next: EditConfig = {
      ...value,
      hook: raw,
      hookText: raw === 'text',
    };
    delete next.hookVariants;
    onChange(next);
  };

  const selectVariants = (items: string[]): void => {
    const selected = HOOK_MODES.filter((mode) => items.includes(mode));
    if (selected.length >= 2) {
      const next: EditConfig = {
        ...value,
        hookVariants: selected,
        hookText: false,
      };
      delete next.hook;
      onChange(next);
      return;
    }
    if (selected.length === 1) {
      const only = selected[0];
      if (!only) return;
      const next: EditConfig = {
        ...value,
        hook: only,
        hookText: only === 'text',
      };
      delete next.hookVariants;
      onChange(next);
      return;
    }
    const next: EditConfig = {
      ...value,
      hook: 'none',
      hookText: false,
    };
    delete next.hookVariants;
    onChange(next);
  };

  return (
    <>
      <div className="flex min-w-0 flex-col gap-2 @[34rem]/options:col-span-2">
        <span className="text-meta text-fg-3">
          Gancho inicial
          <span className="text-fg-4"> · elige uno</span>
        </span>
        <ToggleGroup
          type="single"
          value={comparing ? '' : singleMode}
          onValueChange={selectSingle}
          disabled={disabled}
          variant="outline"
          spacing={CHIP_SPACING}
          className="flex-wrap"
          aria-label="Gancho inicial"
        >
          {HOOK_MODES.map((mode) => (
            <ToggleGroupItem key={mode} value={mode} aria-label={HOOK_MODE_LABEL[mode]} className="group/choice">
              <span aria-hidden className="grid size-3.5 shrink-0 place-items-center rounded-full border-[1.5px] border-current">
                <span className="size-1.5 rounded-full bg-current opacity-0 group-data-[state=on]/choice:opacity-100" />
              </span>
              {HOOK_ICON[mode]}
              {HOOK_MODE_LABEL[mode]}
            </ToggleGroupItem>
          ))}
        </ToggleGroup>
        <p className="text-body-sm text-fg-3">
          Mejor kill al inicio adelanta unos 2 s de la mejor baja al principio del Short sin grabaciones extra.
        </p>
      </div>

      {!value.separateShorts ? (
        <div className="flex min-w-0 flex-col gap-2 @[34rem]/options:col-span-2">
          <span className="text-meta text-fg-3">
            <span className="inline-flex items-center gap-1.5">
              <GitCompareArrows aria-hidden className="size-3.5" />
              Comparar variantes (A/B)
            </span>
            <span className="text-fg-4"> · activa 2 o 3 para generar varios MP4</span>
          </span>
          <ToggleGroup
            type="multiple"
            value={activeVariants}
            onValueChange={selectVariants}
            disabled={disabled}
            variant="outline"
            spacing={CHIP_SPACING}
            className="flex-wrap"
            aria-label="Comparar variantes de gancho"
          >
            {HOOK_MODES.map((mode) => (
              <ToggleGroupItem key={mode} value={mode} aria-label={`Variante ${HOOK_MODE_LABEL[mode]}`}>
                {HOOK_ICON[mode]}
                {HOOK_MODE_LABEL[mode]}
              </ToggleGroupItem>
            ))}
          </ToggleGroup>
          {comparing ? (
            <p className="text-body-sm text-fg-2">
              Se generarán {activeVariants.length} vídeos en una sola revisión reutilizando la misma captura.
            </p>
          ) : null}
        </div>
      ) : null}
    </>
  );
}
