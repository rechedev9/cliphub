'use client';

import type { ReactNode } from 'react';
import { Film, Headphones } from 'lucide-react';
import { KILL_EFFECT_CHOICES, TRANSITION_CHOICES } from '@/lib/produce/option-summaries';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import { CHIP_SPACING, ChoiceDot, OptionBlock, OptionSection, type EditOptionProps } from './option-parts';

export function EffectsOptions({ value, onChange, disabled }: EditOptionProps): ReactNode {
  const portraitShort = value.format === 'short-9x16' && !value.deathReel;
  return (
    <OptionSection>
      <OptionBlock label="Captura y sonido">
        <ToggleGroup
          type="multiple"
          value={[value.capture120Fps ? 'fps120' : '', portraitShort && value.impactSound ? 'sound' : ''].filter(Boolean)}
          onValueChange={(items) => onChange({ ...value, capture120Fps: items.includes('fps120'), impactSound: portraitShort ? items.includes('sound') : value.impactSound })}
          disabled={disabled}
          variant="outline"
          spacing={CHIP_SPACING}
          className="flex-wrap"
        >
          <ToggleGroupItem value="fps120"><Film className="size-4" />Capturar a 120 FPS</ToggleGroupItem>
          {portraitShort ? (
            <ToggleGroupItem value="sound"><Headphones className="size-4" />Sonido de impacto</ToggleGroupItem>
          ) : null}
        </ToggleGroup>
        <p className="text-meta text-fg-3">
          {value.capture120Fps
            ? 'Captura a 120 FPS para una cámara lenta más fluida. Necesita más tiempo y espacio.'
            : 'Captura a 60 FPS. Activa 120 FPS para suavizar la cámara lenta.'}
          {' '}El vídeo se exporta a 60 FPS.
        </p>
        {portraitShort && value.impactSound ? <p className="text-meta text-fg-3">Añade un golpe de graves en las bajas, sin repetirlo en ráfagas rápidas.</p> : null}
        {value.deathReel ? <p className="text-meta text-fg-3">El sonido de impacto acompaña a las kills, así que no suena en un Short de muertes.</p> : null}
      </OptionBlock>

      <OptionBlock label="Efecto de kill" choice="one" half>
        <ToggleGroup
          type="single"
          value={value.killEffect}
          onValueChange={(next) => {
            const picked = KILL_EFFECT_CHOICES.find((choice) => choice.value === next);
            if (picked) onChange({ ...value, killEffect: picked.value });
          }}
          disabled={disabled}
          variant="outline"
          spacing={CHIP_SPACING}
          className="flex-wrap"
        >
          {KILL_EFFECT_CHOICES.map((item) => (
            <ToggleGroupItem key={item.value} value={item.value} aria-label={item.label} title={item.title} className="group/choice">
              <ChoiceDot />
              {item.label}
            </ToggleGroupItem>
          ))}
        </ToggleGroup>
        {portraitShort && value.killEffect === 'velocity' ? (
          <p className="text-meta text-fg-3">Frena hasta 0,5× en las bajas aisladas y acelera para recuperar el ritmo. Las bajas seguidas mantienen su velocidad.</p>
        ) : null}
      </OptionBlock>

      <OptionBlock label="Transiciones" choice="one" half>
        <ToggleGroup
          type="single"
          value={value.transition}
          onValueChange={(next) => {
            const picked = TRANSITION_CHOICES.find((choice) => choice.value === next);
            if (picked) onChange({ ...value, transition: picked.value });
          }}
          disabled={disabled}
          variant="outline"
          spacing={CHIP_SPACING}
          className="flex-wrap"
        >
          {TRANSITION_CHOICES.map((item) => (
            <ToggleGroupItem key={item.value} value={item.value} aria-label={item.label} className="group/choice">
              <ChoiceDot />
              {item.label}
            </ToggleGroupItem>
          ))}
        </ToggleGroup>
      </OptionBlock>
    </OptionSection>
  );
}
