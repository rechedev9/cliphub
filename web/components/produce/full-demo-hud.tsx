'use client';

import { Expand, Upload } from 'lucide-react';
import { useId, useRef, useState, type ReactNode } from 'react';
import {
  CUSTOM_HUD_THEMES,
  customHudTheme,
  hudPortraitBox,
  hudTakesPortrait,
  type CustomHudTheme,
} from '@/lib/custom-hud';
import { uploadFullDemoPortrait, type FullDemoAssetRef, type FullDemoOptions } from '@/lib/full-demo-plan';
import { hudPreviewUrl, needsDrawnPreview } from '@/lib/hud-themes';
import { humanErrorText } from '@/lib/human-error';
import { FULL_DEMO_RADAR_LABEL } from '@/lib/produce/full-demo-brief';
import { cn } from '@/lib/utils';
import type { FullDemoHudChoice } from '@/hooks/use-full-demo-hud-choice';
import { useLateFailure } from '@/hooks/use-late-failure';
import { MapCover } from '@/components/brand/map-cover';
import { Button, DS_FOCUS_RING } from '@/components/ds/button';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ds/dialog';
import { StageMonitor } from '@/components/ds/stage-monitor';
import { FullDemoToggle } from './full-demo-fields';
import { HudCompositionSwitches, HudTeamNameFields, HudThemePicker } from './full-demo-hud-look';
import { NativeHudArt } from './full-demo-native-hud';

type HudKind = 'custom' | 'native';
const HUD_KINDS: readonly { value: HudKind; label: string; detail: string }[] = [
  {
    value: 'custom',
    label: 'Diseño de retransmisión',
    detail: `${CUSTOM_HUD_THEMES.length} diseños con los datos de la demo`,
  },
  { value: 'native', label: 'Original de CS2', detail: 'El HUD nativo del juego' },
];

export function FullDemoHud({
  map,
  radarAvailable,
  options,
  hud,
  onChange,
  onAssetBusy,
  uploadSignal,
}: {
  map: string;
  options: FullDemoOptions;
  hud: FullDemoHudChoice;
  onChange: (options: FullDemoOptions) => void;
  radarAvailable: boolean;
  onAssetBusy: (busy: boolean) => void;
  uploadSignal: () => AbortSignal;
}): ReactNode {
  const { selected, aside } = hud;
  const kind: HudKind = customHudTheme(options.overlays.hud_theme) ? 'custom' : 'native';
  const portrait = options.overlays.hud_portrait;
  const id = useId();
  const [error, setError] = useState<string | null>(null);
  const fail = useLateFailure(setError);
  const [portraitName, setPortraitName] = useState<{ id: string; name: string } | null>(null);
  const portraitInput = useRef<HTMLInputElement>(null);

  async function upload(file: File): Promise<void> {
    const signal = uploadSignal();
    setError(null);
    onAssetBusy(true);
    try {
      const ref = await uploadFullDemoPortrait(file, signal);
      if (signal.aborted) return;
      setPortraitName({ id: ref.id, name: file.name });
      onChange({ ...options, overlays: { ...options.overlays, hud_portrait: ref } });
    } catch (failure) {
      if (!signal.aborted) fail(humanErrorText({ error: failure, lead: 'No se pudo subir el retrato.' }));
    } finally {
      if (!signal.aborted) onAssetBusy(false);
    }
  }

  function removePortrait(): void {
    const { hud_portrait: _portrait, ...overlays } = options.overlays;
    onChange({ ...options, overlays });
  }

  function chooseKind(next: HudKind): void {
    if (next === kind) return;
    setError(null);
    if (next === 'native') hud.choose({ theme: null });
    else if (selected) hud.choose({ theme: selected.id, style: aside.style, portrait: aside.portrait });
  }

  function chooseRadar(enabled: boolean): void {
    const { cliphub_radar: _radar, ...capture } = options.capture;
    onChange({ ...options, capture: enabled ? { ...capture, cliphub_radar: true } : capture });
  }

  return (
      <div className="@container/hud grid min-w-0 gap-4">
        <fieldset className="min-w-0">
          <legend className="sr-only">HUD</legend>
          <div className="grid min-w-0 gap-2.5 @min-[22rem]/hud:grid-cols-2">
            {HUD_KINDS.map((option) => (
              <HudKindCard
                key={option.value}
                name={`${id}-hud`}
                kind={option.value}
                checked={kind === option.value}
                title={option.label}
                detail={option.detail}
                onChange={() => chooseKind(option.value)}
              />
            ))}
          </div>
        </fieldset>
        {kind === 'custom' && selected ? (
          <div className="grid min-w-0 gap-2.5">
            <HudThemePicker
              base={selected.id}
              style={options.overlays.hud_custom}
              editingId={hud.editingId}
              onEditingId={hud.setEditingId}
              backdrop={<PreviewBackdrop map={map} />}
              onSelect={(theme, style) => {
                setError(null);
                hud.choose({ theme, style, portrait });
              }}
            />
            <p className="text-xs text-(--sp-ink-2)">{selected.description}</p>
            <p className="text-xs text-(--sp-ink-3)">
              Todos los diseños añaden bajo el marcador los jugadores vivos de cada bando, la racha de 4 o más rondas, el 3K, 4K o ACE de la ronda, la barra de desactivación con o sin kit y el MVP al cerrar cada ronda.
            </p>
            {hudTakesPortrait(selected.id) ? (
              <div className="min-w-0 space-y-2">
                <p id={id} className="text-xs text-(--sp-ink-2)">
                  Retrato del jugador (opcional)
                </p>
                <input
                  ref={portraitInput}
                  type="file"
                  accept="image/png,image/jpeg"
                  className="sr-only"
                  tabIndex={-1}
                  aria-labelledby={id}
                  onChange={(event) => {
                    const file = event.target.files?.[0];
                    event.target.value = '';
                    if (file) void upload(file);
                  }}
                />
                <div className="flex min-w-0 flex-wrap items-center gap-2">
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    aria-describedby={id}
                    onClick={() => portraitInput.current?.click()}
                  >
                    <Upload aria-hidden />
                    {portrait ? 'Cambiar retrato' : 'Subir retrato'}
                  </Button>
                  {portrait ? (
                    <span className="min-w-0 truncate text-xs text-(--sp-ink-1)">
                      {portraitName?.id === portrait.id ? portraitName.name : 'Retrato subido'}
                    </span>
                  ) : null}
                  {portrait ? (
                    <Button type="button" variant="ghost" size="sm" onClick={removePortrait}>
                      Quitar retrato
                    </Button>
                  ) : null}
                </div>
                <p className="text-xs text-(--sp-ink-3)">
                  PNG o JPG, hasta 10 MB. Un PNG sin fondo encaja como en una retransmisión.
                </p>
                {error ? (
                  <p role="alert" className="text-xs text-(--sp-danger)">
                    {error}
                  </p>
                ) : null}
              </div>
            ) : null}
            <HudCompositionSwitches
              options={options.overlays.hud_options}
              onOptions={(hud_options) => onChange({ ...options, overlays: { ...options.overlays, hud_options } })}
            />
            <label className="flex min-w-0 cursor-pointer items-start gap-3 text-xs">
              <input
                type="checkbox"
                disabled={!radarAvailable && !options.capture.cliphub_radar}
                checked={options.capture.cliphub_radar === true}
                aria-label={FULL_DEMO_RADAR_LABEL}
                aria-describedby={`${id}-radar`}
                onChange={(event) => chooseRadar(event.target.checked)}
                className="mt-0.5 size-4 shrink-0 accent-(--sp-cta-bg)"
              />
              <span className="min-w-0">
                <span className="block font-semibold text-(--sp-ink-1)">{FULL_DEMO_RADAR_LABEL}</span>
                <span id={`${id}-radar`} className="mt-0.5 block text-(--sp-ink-2)">
                  {radarAvailable
                    ? 'Muestra jugadores, orientación, granadas en vuelo, humos, fuego, flashes, explosiones, muertes y la bomba. En Tournament, Huasopeek y MartinezSa se activa por defecto y los números coinciden con las fichas laterales. Cambiarlo requiere volver a grabar.'
                    : 'Este mapa aún no está calibrado. Usa el radar de CS2.'}
                </span>
              </span>
            </label>
            <HudTeamNameFields
              names={options.overlays.team_names}
              onNames={(team_names) => onChange({ ...options, overlays: { ...options.overlays, team_names } })}
            />
          </div>
        ) : (
          <p className="text-xs text-(--sp-ink-2)">
            Vida, munición, radar, killfeed y la mira del jugador. Arriba queda la barra de equipos de CS2, con el dinero y la utilidad de ambos equipos.
          </p>
        )}
      </div>
  );
}

export function FullDemoTrueView({
  options,
  onChange,
}: {
  options: FullDemoOptions;
  onChange: (options: FullDemoOptions) => void;
}): ReactNode {
  const noteId = useId();
  const { trueview, ...capture } = options.capture;
  return (
    <div className="grid min-w-0 gap-1">
      <FullDemoToggle
        label="Grabar con TrueView"
        value={trueview === true}
        describedBy={noteId}
        onChange={(enabled) => onChange({ ...options, capture: enabled ? { ...capture, trueview: true } : capture })}
      />
      <p id={noteId} className="text-xs text-(--sp-ink-2)">
        TrueView de CS2 recrea la cámara con los movimientos del propio jugador, como la vio él.
      </p>
    </div>
  );
}

export function FullDemoHudPreview({
  options,
  map,
}: {
  options: FullDemoOptions;
  map: string;
}): ReactNode {
  const theme = customHudTheme(options.overlays.hud_theme);
  const portrait = options.overlays.hud_portrait;
  const previewName = theme ? `HUD ${options.overlays.hud_custom?.name ?? theme.name}` : 'HUD original de CS2';

  return (
    <Dialog>
      <StageMonitor
        aspect="16:9"
        title="Ejemplo"
        subtitle={previewName}
        headerActions={
          <DialogTrigger asChild>
            <Button type="button" variant="secondary" size="sm">
              <Expand aria-hidden />
              Ampliar
            </Button>
          </DialogTrigger>
        }
      >
        <DialogTrigger asChild>
          <button
            type="button"
            aria-label={`Ampliar ${previewName}`}
            className={cn('relative block size-full overflow-hidden text-left', DS_FOCUS_RING)}
          >
            <HudPreview map={map} theme={theme} portrait={portrait} overlays={options.overlays} />
          </button>
        </DialogTrigger>
      </StageMonitor>

      <DialogContent className="max-h-[92dvh] gap-4 overflow-y-auto p-4 sm:max-w-[min(1540px,calc(100%-3rem))]">
        <DialogHeader>
          <DialogTitle>{previewName} · Ejemplo con datos ilustrativos</DialogTitle>
        </DialogHeader>
        <div className="min-w-0 overflow-hidden rounded-[var(--sp-radius-control)] border border-(--sp-hairline)">
          <HudPreview map={map} theme={theme} portrait={portrait} overlays={options.overlays} />
        </div>
      </DialogContent>
    </Dialog>
  );
}

function HudKindCard({
  name,
  kind,
  checked,
  title,
  detail,
  onChange,
}: {
  name: string;
  kind: HudKind;
  checked: boolean;
  title: string;
  detail: string;
  onChange: () => void;
}): ReactNode {
  const detailId = useId();
  const mark = kind === 'custom' ? 'bg-(--sp-brand-pulse)' : 'bg-(--sp-ink-3)';
  return (
    <label
      className={cn(
        'flex min-w-0 cursor-pointer items-center gap-3 rounded-[var(--sp-radius-card)] border p-2.5 transition-colors',
        'border-(--sp-hairline) bg-(--sp-surface-shell) hover:border-(--sp-hairline-strong)',
        'has-[:checked]:border-(--sp-brand-pulse)/70 has-[:checked]:bg-(--sp-surface-elevated)',
        'has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-white/60',
      )}
    >
      <span aria-hidden className="relative block aspect-video w-14 shrink-0 overflow-hidden rounded-[4px] bg-(--sp-surface-card)">
        <span className={cn('absolute top-1 left-1/2 h-1.5 -translate-x-1/2 rounded-[2px]', kind === 'custom' ? 'w-3/5' : 'w-[30%]', mark)} />
        <span className={cn('absolute bottom-1 left-1 h-1.5 w-[30%] rounded-[2px]', mark)} />
      </span>
      <span className="flex min-w-0 flex-col gap-0.5">
        <span className="text-xs font-semibold text-(--sp-ink-1)">{title}</span>
        <span id={detailId} className="text-xs text-(--sp-ink-3)">
          {detail}
        </span>
      </span>
      <input
        type="radio"
        name={name}
        checked={checked}
        aria-label={title}
        aria-describedby={detailId}
        onChange={onChange}
        className="sr-only"
      />
    </label>
  );
}

function HudPreview({
  map,
  theme,
  portrait,
  overlays,
}: {
  map: string;
  theme?: CustomHudTheme;
  portrait?: FullDemoAssetRef | null;
  overlays: FullDemoOptions['overlays'];
}): ReactNode {
  const box = portrait ? hudPortraitBox(theme) : null;
  const hasPortrait = box !== null;
  const drawn =
    theme && !hasPortrait && needsDrawnPreview(overlays.hud_custom, overlays.hud_options, overlays.team_names)
      ? hudPreviewUrl({
          base: theme.id,
          style: overlays.hud_custom,
          options: overlays.hud_options,
          names: overlays.team_names,
        })
      : null;
  const name = overlays.hud_custom?.name ?? theme?.name;
  return (
    <div className="relative isolate aspect-video w-full overflow-hidden bg-(--sp-canvas)">
      <PreviewBackdrop map={map} />
      {theme ? (
        <img
          src={drawn ?? `/hud/${theme.id}${hasPortrait ? '-portrait' : ''}.webp`}
          alt={`Vista previa del HUD ${name}`}
          className="absolute inset-0 size-full object-contain"
          width={1920}
          height={1080}
        />
      ) : (
        <NativeHudArt />
      )}
      {box && portrait ? (
        <img
          src={`/api/full-demo/overlay-images/${portrait.id}`}
          alt="Retrato del jugador"
          className="absolute object-contain object-bottom"
          style={{
            left: `${(box.x / 1920) * 100}%`,
            top: `${(box.y / 1080) * 100}%`,
            width: `${(box.width / 1920) * 100}%`,
            height: `${(box.height / 1080) * 100}%`,
          }}
        />
      ) : null}
    </div>
  );
}

export function PreviewBackdrop({ map }: { map: string }): ReactNode {
  return <MapCover map={map} className="absolute inset-0" imageClassName="brightness-[0.8]" />;
}
