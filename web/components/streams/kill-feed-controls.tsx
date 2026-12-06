'use client';

import type { ReactNode } from 'react';
import { STREAMER_BANNER_MAX_POSITION, STREAMER_BANNER_MIN_POSITION } from '@/lib/stream-preview';
import { Button } from '@/components/ds/button';
import { Slider } from '@/components/ds/slider';
import { Switch } from '@/components/ds/switch';
import { StreamStepCard } from '@/components/streams/step-card';

export function StreamKillFeedControls({
  centered,
  position,
  hasExplicitPosition,
  busy,
  onCenteredChange,
  onPositionChange,
  onResetPosition,
}: {
  centered: boolean;
  position: number | null;
  hasExplicitPosition: boolean;
  busy: boolean;
  onCenteredChange: (centered: boolean) => void;
  onPositionChange: (position: number) => void;
  onResetPosition: () => void;
}): ReactNode {
  return (
    <StreamStepCard
      title="Kill feed centrada"
      control={
        <Switch
          aria-label="Kill feed centrada"
          checked={centered}
          disabled={busy}
          onCheckedChange={onCenteredChange}
        />
      }
    >
      {centered ? (
        <>
          <p className="text-xs text-(--sp-ink-3)">
            Mientras salen tus kills, la kill feed del directo se recorta tal cual, con los bordes difuminados, y aparece centrada bajo el marcador.
          </p>
          {position === null ? null : (
            <>
              <label htmlFor="kill-feed-position" className="text-xs text-(--sp-ink-3)">
                Altura · {Math.round(position * 100)} %{hasExplicitPosition ? '' : ' (bajo el marcador)'}
              </label>
              <Slider
                id="kill-feed-position"
                min={STREAMER_BANNER_MIN_POSITION}
                max={STREAMER_BANNER_MAX_POSITION}
                step="0.001"
                value={position}
                disabled={busy}
                aria-valuetext={`${Math.round(position * 100)} % desde arriba`}
                onChange={(event) => onPositionChange(Number(event.target.value))}
              />
            </>
          )}
          {hasExplicitPosition ? (
            <Button type="button" variant="ghost" size="sm" disabled={busy} onClick={onResetPosition} className="self-start">
              Volver bajo el marcador
            </Button>
          ) : null}
        </>
      ) : (
        <p className="text-xs text-(--sp-ink-3)">Desactivada. El recorte vertical deja fuera la kill feed original.</p>
      )}
    </StreamStepCard>
  );
}
