'use client';

import { useState, type ReactNode } from 'react';
import type { StreamerBannerPlatform } from '@/lib/api/streams';
import { STREAMER_BANNER_MAX_POSITION, STREAMER_BANNER_MIN_POSITION } from '@/lib/stream-preview';
import { Button } from '@/components/ds/button';
import { Input } from '@/components/ds/input';
import { Slider } from '@/components/ds/slider';
import { Switch } from '@/components/ds/switch';
import { StreamStepCard } from '@/components/streams/step-card';
import { cn } from '@/lib/utils';

export const STREAM_SLIDER_CLASS = 'min-h-10 w-full accent-(--sp-cta-bg) disabled:opacity-45';

export function StreamBannerControls({
  nick,
  nickValid,
  platform,
  position,
  hasExplicitPosition,
  slideEnabled,
  busy,
  onNickChange,
  onPlatformChange,
  onPositionChange,
  onResetPosition,
  onSlideChange,
}: {
  nick: string;
  nickValid: boolean;
  platform: StreamerBannerPlatform;
  position: number;
  hasExplicitPosition: boolean;
  slideEnabled: boolean;
  busy: boolean;
  onNickChange: (nick: string) => void;
  onPlatformChange: (platform: StreamerBannerPlatform) => void;
  onPositionChange: (position: number) => void;
  onResetPosition: () => void;
  onSlideChange: (slideEnabled: boolean) => void;
}): ReactNode {
  const [armed, setArmed] = useState(false);
  const enabled = nick.trim() !== '' || armed;

  return (
    <StreamStepCard
      title="Banner del streamer"
      control={
        <Switch
          aria-label="Banner del streamer"
          checked={enabled}
          disabled={busy}
          onCheckedChange={(next) => {
            setArmed(next);
            if (!next && nick !== '') onNickChange('');
          }}
        />
      }
    >
      {enabled ? (
        <>
          <div className="flex gap-1.5" role="group" aria-label="Plataforma">
            {(['twitch', 'kick'] as const).map((entry) => (
              <Button
                key={entry}
                type="button"
                variant={platform === entry ? 'primary' : 'secondary'}
                size="sm"
                disabled={busy}
                aria-pressed={platform === entry}
                onClick={() => onPlatformChange(entry)}
              >
                {entry === 'twitch' ? 'Twitch' : 'Kick'}
              </Button>
            ))}
          </div>
          <Input
            id="streamer-nick"
            aria-label="Nick del streamer"
            value={nick}
            disabled={busy}
            maxLength={25}
            pattern="[A-Za-z0-9_]{1,25}"
            aria-invalid={!nickValid}
            onChange={(e) => onNickChange(e.target.value)}
            placeholder="zacketizorcs2"
            className="font-mono"
          />
          {nickValid ? null : (
            <p role="alert" className="text-xs text-(--sp-danger)">
              Usa solo letras, números o guiones bajos (máximo 25).
            </p>
          )}
          <div className="flex items-center justify-between gap-2 text-xs text-(--sp-ink-3)">
            <label htmlFor="streamer-banner-position" className="text-xs text-(--sp-ink-3)">
              Posición · {Math.round(position * 100)} %
            </label>
            <button
              type="button"
              disabled={busy}
              aria-pressed={slideEnabled}
              onClick={() => onSlideChange(!slideEnabled)}
              className={cn(
                'min-h-8 text-xs transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white/50',
                slideEnabled ? 'font-medium text-(--sp-ink-1)' : 'text-(--sp-ink-3) hover:text-(--sp-ink-2)',
              )}
            >
              Deslizamiento: {slideEnabled ? 'sí' : 'no'}
            </button>
          </div>
          <Slider
            id="streamer-banner-position"
            min={STREAMER_BANNER_MIN_POSITION}
            max={STREAMER_BANNER_MAX_POSITION}
            step="0.001"
            value={position}
            disabled={busy}
            aria-valuetext={`${Math.round(position * 100)} % desde arriba`}
            onChange={(event) => onPositionChange(Number(event.target.value))}
          />
          {hasExplicitPosition ? (
            <Button type="button" variant="ghost" size="sm" disabled={busy} onClick={onResetPosition} className="self-start">
              Restablecer posición
            </Button>
          ) : null}
        </>
      ) : (
        <p className="text-xs text-(--sp-ink-3)">Sin banner. Actívalo para mostrar tu nombre de canal en el Short.</p>
      )}
    </StreamStepCard>
  );
}
