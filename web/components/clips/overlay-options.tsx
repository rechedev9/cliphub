'use client';

import type { ReactNode } from 'react';
import { Crosshair, Rewind, Spline, UserRound } from 'lucide-react';
import { DEFAULT_VICTIM_REPLAY_SPEED, VICTIM_REPLAY_SPEEDS, isVictimReplaySpeed } from '@/lib/api/types';
import { victimReplaySeconds } from '@/lib/produce/short-selection';
import { BRAND_NAME } from '@/lib/product-name';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import { CHIP_SPACING, ChoiceDot, OptionBlock, OptionSection, type EditOptionProps } from './option-parts';
import { RadarOptions } from './radar-options';
import { VerticalHudOptions } from './vertical-hud-options';

export type OverlayOptionsProps = EditOptionProps & { verticalHud: boolean; radar: boolean };

function speedLabel(speed: number): string {
  return `${String(speed).replace('.', ',')}x`;
}

export function OverlayOptions({ value, onChange, disabled, verticalHud, radar }: OverlayOptionsProps): ReactNode {
  const portraitShort = value.format === 'short-9x16' && !value.deathReel;
  const replay = value.victimReplay === true && !value.deathReel;
  const hudFeed = portraitShort && verticalHud && value.verticalHud === true;
  const replayExtra = Math.round(victimReplaySeconds({ victimReplay: true, victimReplaySpeed: value.victimReplaySpeed ?? DEFAULT_VICTIM_REPLAY_SPEED }));
  let killfeedNote = `${BRAND_NAME} dibuja tus kills en el centro, arriba del Short, en lugar de la kill feed de CS2.`;
  if (value.deathReel) killfeedNote = 'La kill feed centrada y el HUD vertical muestran kills, así que no salen en un Short de muertes.';
  else if (hudFeed) killfeedNote = 'El HUD vertical la incluye, debajo del marcador.';
  return (
    <OptionSection>
      <OptionBlock label="Repetición">
        <ToggleGroup
          type="multiple"
          value={replay ? ['victim-replay'] : []}
          onValueChange={(items) => onChange({ ...value, victimReplay: items.includes('victim-replay') })}
          disabled={disabled || value.deathReel === true}
          variant="outline"
          spacing={CHIP_SPACING}
          className="flex-wrap"
        >
          <ToggleGroupItem value="victim-replay" aria-label="Desde la víctima">
            <Rewind className="size-4" />
            Desde la víctima
          </ToggleGroupItem>
        </ToggleGroup>
        {value.deathReel ? (
          <p className="text-body-sm text-fg-3">La repetición muestra una kill desde la víctima, así que no sale en un Short de muertes.</p>
        ) : null}
        {replay ? (
          <>
            <span className="text-meta text-fg-3">Velocidad · elige una</span>
            <ToggleGroup
              type="single"
              value={String(value.victimReplaySpeed ?? DEFAULT_VICTIM_REPLAY_SPEED)}
              onValueChange={(raw) => {
                const speed = Number(raw);
                if (isVictimReplaySpeed(speed)) onChange({ ...value, victimReplaySpeed: speed });
              }}
              disabled={disabled}
              variant="outline"
              spacing={CHIP_SPACING}
              className="flex-wrap"
              aria-label="Velocidad de la repetición"
            >
              {VICTIM_REPLAY_SPEEDS.map((speed) => (
                <ToggleGroupItem key={speed} value={String(speed)} aria-label={`Velocidad ${speedLabel(speed)}`} className="group/choice">
                  <ChoiceDot />
                  {speedLabel(speed)}
                </ToggleGroupItem>
              ))}
            </ToggleGroup>
            <p className="text-body-sm text-fg-3">
              Tras cada jugada, su última baja otra vez, vista por quien muere. A 1x va a velocidad real. Alarga el vídeo unos {replayExtra} s por jugada.
            </p>
          </>
        ) : null}
      </OptionBlock>

      <OptionBlock label="Sobre el juego" choice="many">
        <ToggleGroup
          type="multiple"
          value={[value.playerLabels ? 'player-labels' : '', value.grenadeTrails ? 'grenade-trails' : ''].filter(Boolean)}
          onValueChange={(items) =>
            onChange({ ...value, playerLabels: items.includes('player-labels'), grenadeTrails: items.includes('grenade-trails') })
          }
          disabled={disabled}
          variant="outline"
          spacing={CHIP_SPACING}
          className="flex-wrap"
        >
          <ToggleGroupItem value="player-labels" aria-label="Nombres y vida">
            <UserRound className="size-4" />
            Nombres y vida
          </ToggleGroupItem>
          <ToggleGroupItem value="grenade-trails" aria-label="Estelas de granadas">
            <Spline className="size-4" />
            Estelas de granadas
          </ToggleGroupItem>
        </ToggleGroup>
        {value.playerLabels || value.grenadeTrails ? (
          <p className="text-body-sm text-fg-3">
            Se leen de la demo y se dibujan sobre la jugada: nombre y vida de tus compañeros y de los rivales que CS2 marca como vistos o que dañas, y la trayectoria de las granadas de tu equipo. Se ocultan con la mira de zoom o al morir y se ven a través de las paredes.
          </p>
        ) : null}
      </OptionBlock>

      <OptionBlock label="Radar">
        <RadarOptions value={value} onChange={onChange} disabled={disabled} allowed={radar && !value.nativeHud} />
      </OptionBlock>

      {portraitShort ? (
        <OptionBlock label="Marcador">
          <VerticalHudOptions value={value} onChange={onChange} disabled={disabled} allowed={verticalHud} />
        </OptionBlock>
      ) : null}

      {value.format === 'short-9x16' ? (
        <OptionBlock label="Kill feed">
          <ToggleGroup
            type="multiple"
            value={value.centeredKillfeed || hudFeed ? ['centered-killfeed'] : []}
            onValueChange={(items) => onChange({ ...value, centeredKillfeed: items.includes('centered-killfeed') })}
            disabled={disabled || hudFeed || value.deathReel === true}
            variant="outline"
            spacing={CHIP_SPACING}
            className="flex-wrap"
          >
            <ToggleGroupItem value="centered-killfeed" aria-label="Kill feed centrada arriba">
              <Crosshair className="size-4" />
              Centrada arriba
            </ToggleGroupItem>
          </ToggleGroup>
          <p className="text-body-sm text-fg-3">{killfeedNote}</p>
        </OptionBlock>
      ) : null}
    </OptionSection>
  );
}
