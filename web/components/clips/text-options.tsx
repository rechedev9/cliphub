'use client';

import type { ReactNode } from 'react';
import { ListOrdered, PanelTop, Percent, Trophy, Type } from 'lucide-react';
import { BOOKEND_TEXT_MAX_LENGTH, type EditConfig } from '@/lib/api/types';
import { OVERLAY_LANGUAGE_LABEL, OVERLAY_LANGUAGES, isOverlayLanguage } from '@/lib/overlay-language';
import { cn } from '@/lib/utils';
import { Input } from '@/components/ui/input';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import { HookOptions } from './hook-options';
import { CHIP_SPACING, ChoiceDot, OptionBlock, OptionSection, type EditOptionProps } from './option-parts';

const COUNTER_THRESHOLD = BOOKEND_TEXT_MAX_LENGTH - 20;

export type TextOptionsProps = EditOptionProps & { killCounter: boolean };

export function TextOptions({ value, onChange, disabled, killCounter }: TextOptionsProps): ReactNode {
  return (
    <OptionSection>
      <OptionBlock label="Idioma de los textos del vídeo" choice="one">
        <ToggleGroup
          type="single"
          value={value.overlayLanguage ?? 'es'}
          onValueChange={(language) => {
            if (isOverlayLanguage(language)) onChange({ ...value, overlayLanguage: language });
          }}
          disabled={disabled}
          variant="outline"
          spacing={CHIP_SPACING}
          className="flex-wrap"
          aria-label="Idioma de los textos del vídeo"
        >
          {OVERLAY_LANGUAGES.map((language) => (
            <ToggleGroupItem key={language} value={language} aria-label={OVERLAY_LANGUAGE_LABEL[language]} className="group/choice">
              <ChoiceDot />
              {OVERLAY_LANGUAGE_LABEL[language]}
            </ToggleGroupItem>
          ))}
        </ToggleGroup>
        <p className="text-body-sm text-fg-3">
          El título automático, las insignias, la probabilidad de victoria, las tarjetas y el marcador vertical. Los textos que escribes tú salen tal cual.
        </p>
      </OptionBlock>

      {value.deathReel ? null : <HookOptions value={value} onChange={onChange} disabled={disabled} />}

      <OptionBlock label="Texto automático" choice="many">
        <ToggleGroup
          type="multiple"
          value={[value.hookText ? 'hook-text' : '', value.killCounter ? 'kill-counter' : '', value.playBadges ? 'play-badges' : '', value.winProbability ? 'win-probability' : ''].filter(Boolean)}
          onValueChange={(items) => {
            const wantsText = items.includes('hook-text');
            const next: EditConfig = {
              ...value,
              hookText: wantsText,
              killCounter: items.includes('kill-counter'),
              playBadges: items.includes('play-badges'),
              winProbability: items.includes('win-probability'),
            };
            if (!next.hookVariants?.length && wantsText !== value.hookText) {
              if (wantsText) next.hook = 'text';
              else next.hook = value.hook === 'best_kill' ? 'best_kill' : 'none';
            }
            onChange(next);
          }}
          disabled={disabled || value.deathReel === true}
          variant="outline"
          spacing={CHIP_SPACING}
          className="flex-wrap"
        >
          <ToggleGroupItem value="hook-text" aria-label="Título automático">
            <Type className="size-4" />
            Título automático
          </ToggleGroupItem>
          {killCounter ? (
            <ToggleGroupItem value="kill-counter" aria-label="Contador de kills">
              <ListOrdered className="size-4" />
              Contador de kills
            </ToggleGroupItem>
          ) : null}
          <ToggleGroupItem value="play-badges" aria-label="Insignias de jugada">
            <Trophy className="size-4" />
            Insignias de jugada
          </ToggleGroupItem>
          <ToggleGroupItem value="win-probability" aria-label="Probabilidad de victoria">
            <Percent className="size-4" />
            Probabilidad de victoria
          </ToggleGroupItem>
        </ToggleGroup>
        {value.deathReel ? (
          <p className="text-body-sm text-fg-3">El gancho y estos textos cuentan kills, así que no salen en un Short de muertes.</p>
        ) : null}
        {killCounter ? null : (
          <p className="text-body-sm text-fg-3">El contador de kills es para un solo jugador, y este vídeo sigue a varios.</p>
        )}
        {value.playBadges ? (
          <p className="text-body-sm text-fg-3">
            Tras la última baja de cada jugada, una insignia nombra el clutch (1vX, ganado si se sabe), el ace o la multikill.
          </p>
        ) : null}
        {value.winProbability ? (
          <p className="text-body-sm text-fg-3">
            Tras el plantado, el % de victoria de cada equipo mientras queden 5 s o más de bomba y 2 o más vivos por bando. Las partidas analizadas antes de esta versión no lo muestran hasta reanalizarlas.
          </p>
        ) : null}
      </OptionBlock>

      <OptionBlock label="Apertura y cierre" choice="many">
        <ToggleGroup
          type="multiple"
          value={[value.intro ? 'intro' : '', value.outro ? 'outro' : ''].filter(Boolean)}
          onValueChange={(items) =>
            onChange({ ...value, intro: items.includes('intro'), outro: items.includes('outro') })
          }
          disabled={disabled}
          variant="outline"
          spacing={CHIP_SPACING}
          className="flex-wrap"
        >
          <ToggleGroupItem value="intro" aria-label="Apertura">
            <PanelTop className="size-4" />
            Apertura
          </ToggleGroupItem>
          <ToggleGroupItem value="outro" aria-label="Cierre">
            <PanelTop className="size-4 rotate-180" />
            Cierre
          </ToggleGroupItem>
        </ToggleGroup>

        <div className="grid min-w-0 gap-3 @[34rem]/options:grid-cols-2">
          <BookendTextField
            label="Título de apertura"
            value={value.introText ?? ''}
            visible={value.intro}
            placeholder="Ej. ACE en Mirage (vacío: se genera solo)"
            disabled={disabled}
            onChange={(introText) => onChange({ ...value, introText })}
          />
          <BookendTextField
            label="Texto de cierre"
            value={value.outroText ?? ''}
            visible={value.outro}
            placeholder="Ej. @tunick (por defecto: ClipHub)"
            disabled={disabled}
            onChange={(outroText) => onChange({ ...value, outroText })}
          />
        </div>
      </OptionBlock>
    </OptionSection>
  );
}

function BookendTextField({
  label,
  value,
  visible,
  placeholder,
  disabled,
  onChange,
}: {
  label: string;
  value: string;
  visible: boolean;
  placeholder: string;
  disabled: boolean;
  onChange: (value: string) => void;
}): ReactNode {
  const near = value.length >= COUNTER_THRESHOLD;
  return (
    <div
      className={cn(
        'min-w-0 overflow-hidden transition-[max-height,opacity] duration-200 ease-out',
        visible ? 'max-h-24 opacity-100 visible' : 'max-h-0 opacity-0 invisible',
      )}
    >
      <div className="flex flex-col gap-1.5 pt-1">
        <div className="flex items-center justify-between gap-2">
          <span className="text-meta text-fg-3">
            {label}
          </span>
          {near ? (
            <span
              className={cn(
                '[font-size:var(--text-meta)] tabular-nums text-fg-3',
                value.length >= BOOKEND_TEXT_MAX_LENGTH && 'text-destructive',
              )}
            >
              {value.length}/{BOOKEND_TEXT_MAX_LENGTH}
            </span>
          ) : null}
        </div>
        <Input
          value={value}
          placeholder={placeholder}
          maxLength={BOOKEND_TEXT_MAX_LENGTH}
          disabled={disabled || !visible}
          tabIndex={visible ? 0 : -1}
          onChange={(e) => onChange(e.target.value)}
          aria-label={label}
          title={placeholder}
          className="w-full"
        />
      </div>
    </div>
  );
}
