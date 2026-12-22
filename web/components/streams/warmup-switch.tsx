'use client';

import { useCallback, useSyncExternalStore, type ReactNode } from 'react';
import { canRecheckWarmup, IGNORE_WARMUP_KEY, warmupNote } from '@/lib/streams/warmup';
import { Button } from '@/components/ds/button';
import { Switch } from '@/components/ds/switch';

const listeners = new Set<() => void>();

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function readIgnoreWarmup(): boolean {
  return window.localStorage.getItem(IGNORE_WARMUP_KEY) === '1';
}

export function useIgnoreWarmup(): [boolean, (ignore: boolean) => void] {
  const ignore = useSyncExternalStore(subscribe, readIgnoreWarmup, () => false);
  const setIgnore = useCallback((next: boolean) => {
    window.localStorage.setItem(IGNORE_WARMUP_KEY, next ? '1' : '0');
    for (const listener of listeners) listener();
  }, []);
  return [ignore, setIgnore];
}

export function WarmupSwitch({
  ignore,
  leftOut,
  unchecked,
  checked,
  disabled,
  rescanning,
  onChange,
  onRescan,
}: {
  ignore: boolean;
  leftOut: number;
  unchecked: number;
  checked: boolean;
  disabled: boolean;
  rescanning: boolean;
  onChange: (ignore: boolean) => void;
  onRescan: () => void;
}): ReactNode {
  const result = { ignore, leftOut, unchecked, checked };
  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-center justify-between gap-3">
        <span className="flex flex-col gap-0.5">
          <span id="ignore-warmup-label" className="text-xs font-semibold text-(--sp-ink-1)">
            Ignorar calentamiento
          </span>
          <span className="text-xs text-(--sp-ink-3)" aria-live="polite">
            {warmupNote(result)}
          </span>
        </span>
        <Switch checked={ignore} disabled={disabled} aria-labelledby="ignore-warmup-label" onCheckedChange={onChange} />
      </div>
      {canRecheckWarmup(result) ? (
        <Button variant="secondary" size="sm" disabled={disabled || rescanning} onClick={onRescan}>
          Volver a buscar
        </Button>
      ) : null}
    </div>
  );
}
