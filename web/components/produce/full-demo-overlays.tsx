'use client';

import { useId, useState, type ReactNode } from 'react';
import { withFullDemoRoundTitles, withFullDemoStoryOverlay, type FullDemoOptions, type FullDemoRoundTitle } from '@/lib/full-demo-plan';
import { introDesignGallery, introDesignPreviewUrl } from '@/lib/overlay-design-gallery';
import {
  FULL_DEMO_HALFTIME_LABEL,
  FULL_DEMO_HALFTIME_NOTE,
  FULL_DEMO_SOURCE_LABEL,
  FULL_DEMO_SOURCES,
  FULL_DEMO_SUBSCRIBE_LABEL,
  FULL_DEMO_SUBSCRIBE_NOTE,
} from '@/lib/produce/full-demo-brief';
import { brandSubscribeOf } from '@/lib/brand-kit';
import { useBrandKit } from '@/components/clips/brand-kit-editor';
import { DesignSelector, SafeCoverImage } from '@/components/produce/design-selector';
import { FullDemoChoice, FullDemoToggle } from './full-demo-fields';
import { PreviewBackdrop } from './full-demo-hud';

function StoryOverlayToggle({
  label,
  note,
  value,
  onChange,
}: {
  label: string;
  note: string;
  value: boolean;
  onChange: (value: boolean) => void;
}): ReactNode {
  const noteId = useId();
  return (
    <div className="grid min-w-0 gap-1">
      <FullDemoToggle label={label} value={value} describedBy={noteId} onChange={onChange} />
      <p id={noteId} className="text-xs text-(--sp-ink-3)">
        {note}
      </p>
    </div>
  );
}

export function FullDemoOverlays({
  options,
  map,
  onChange,
  onAssetBusy,
}: {
  options: FullDemoOptions;
  map: string;
  onChange: (options: FullDemoOptions) => void;
  onAssetBusy: (busy: boolean) => void;
}): ReactNode {
  void onAssetBusy;
  const { kit } = useBrandKit();
  const card = kit ? brandSubscribeOf(kit) : undefined;
  const subscribeNote =
    options.overlays.brand?.subscribe || (options.overlays.subscribe !== true && card)
      ? `${FULL_DEMO_SUBSCRIBE_NOTE} Con tu logo y el nombre del canal del kit de marca.`
      : FULL_DEMO_SUBSCRIBE_NOTE;
  const chosen = options.overlays.theme === 'hud' ? 'hud' : 'neon';
  function choose(theme: string): void {
    if (theme === 'hud' || theme === 'neon-violet') onChange({ ...options, overlays: { ...options.overlays, theme } });
  }
  return (
    <div className="grid min-w-0 gap-3">
      <DesignSelector
        label="Diseño"
        items={introDesignGallery(options.overlays)}
        shape="video"
        backdrop={<PreviewBackdrop map={map} />}
        onSelect={choose}
      />
      {options.overlays.scoreboard ? (
        <figure className="grid min-w-0 max-w-64 gap-1.5">
          <span className="relative isolate block aspect-video w-full overflow-hidden rounded-[var(--sp-radius-control)] border border-(--sp-hairline) bg-(--sp-canvas)">
            <PreviewBackdrop map={map} />
            <SafeCoverImage
              src={introDesignPreviewUrl({ design: chosen, overlays: options.overlays, outro: true })}
              className="absolute inset-0 object-contain"
            />
          </span>
          <figcaption className="text-xs text-(--sp-ink-3)">El marcador final, con el mismo diseño.</figcaption>
        </figure>
      ) : null}
      <FullDemoChoice
        label={FULL_DEMO_SOURCE_LABEL}
        value={options.source_kind}
        options={FULL_DEMO_SOURCES}
        onChange={(source_kind) => onChange({ ...options, source_kind })}
      />
      <StoryOverlayToggle
        label={FULL_DEMO_HALFTIME_LABEL}
        note={FULL_DEMO_HALFTIME_NOTE}
        value={options.overlays.halftime === true}
        onChange={(enabled) => onChange(withFullDemoStoryOverlay(options, 'halftime', enabled))}
      />
      <StoryOverlayToggle
        label={FULL_DEMO_SUBSCRIBE_LABEL}
        note={subscribeNote}
        value={options.overlays.subscribe === true}
        onChange={(enabled) => onChange(withFullDemoStoryOverlay(options, 'subscribe', enabled, card))}
      />
      <RoundTitlesEditor options={options} onChange={onChange} />
    </div>
  );
}

function RoundTitlesEditor({
  options,
  onChange,
}: {
  options: FullDemoOptions;
  onChange: (options: FullDemoOptions) => void;
}): ReactNode {
  const entries = options.round_titles ?? [];
  const [open, setOpen] = useState(entries.length > 0);
  const [newRound, setNewRound] = useState('');
  const [newTitle, setNewTitle] = useState('');

  function commit(next: readonly FullDemoRoundTitle[]): void {
    onChange(withFullDemoRoundTitles(options, next));
  }

  function addEntry(): void {
    const roundNum = Number(newRound);
    const trimmed = newTitle.trim();
    if (!Number.isInteger(roundNum) || roundNum < 1 || roundNum > 999 || trimmed === '') return;
    const filtered = entries.filter((entry) => entry.round !== roundNum);
    commit([...filtered, { round: roundNum, title: trimmed }]);
    setNewRound('');
    setNewTitle('');
  }

  let toggleLabel = 'Añadir';
  if (open) toggleLabel = 'Ocultar';
  else if (entries.length > 0) toggleLabel = `Editar (${entries.length})`;

  return (
    <div className="grid min-w-0 gap-2 border-t border-(--sp-hairline) pt-3">
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-medium text-(--sp-ink-2)">Tarjetas de título por ronda</span>
        <button
          type="button"
          onClick={() => setOpen((value) => !value)}
          className="cursor-pointer rounded-md px-2 py-1 text-xs font-medium text-(--sp-ink-2) transition-colors hover:bg-(--sp-surface-2) hover:text-(--sp-ink)"
        >
          {toggleLabel}
        </button>
      </div>
      {open ? (
        <div className="grid gap-2">
          {entries.map((entry) => (
            <div key={entry.round} className="flex items-center gap-2">
              <span className="w-10 shrink-0 font-mono text-xs tabular-nums text-(--sp-ink-3)">R{entry.round}</span>
              <input
                value={entry.title}
                maxLength={240}
                onChange={(event) => {
                  const value = event.target.value;
                  commit(entries.map((item) => (item.round === entry.round ? { ...item, title: value } : item)));
                }}
                className="h-8 flex-1 rounded-md border border-(--sp-hairline) bg-(--sp-surface-2) px-2.5 text-xs text-(--sp-ink) outline-none focus:border-(--sp-accent)"
              />
              <button
                type="button"
                onClick={() => commit(entries.filter((item) => item.round !== entry.round))}
                className="cursor-pointer rounded-md px-2 py-1 text-xs text-(--sp-ink-3) transition-colors hover:bg-(--sp-surface-2) hover:text-(--sp-ink)"
              >
                Quitar
              </button>
            </div>
          ))}
          <div className="flex flex-wrap items-center gap-2">
            <input
              type="number"
              min={1}
              max={999}
              placeholder="Ronda"
              value={newRound}
              onChange={(event) => setNewRound(event.target.value)}
              className="h-8 w-20 rounded-md border border-(--sp-hairline) bg-(--sp-surface-2) px-2.5 text-xs text-(--sp-ink) outline-none focus:border-(--sp-accent)"
            />
            <input
              placeholder="Título o comentario de la ronda"
              maxLength={240}
              value={newTitle}
              onChange={(event) => setNewTitle(event.target.value)}
              className="h-8 min-w-44 flex-1 rounded-md border border-(--sp-hairline) bg-(--sp-surface-2) px-2.5 text-xs text-(--sp-ink) outline-none focus:border-(--sp-accent)"
            />
            <button
              type="button"
              onClick={addEntry}
              className="cursor-pointer rounded-md border border-(--sp-hairline) bg-(--sp-surface-2) px-2.5 py-1 text-xs font-medium text-(--sp-ink) transition-colors hover:bg-(--sp-surface-3)"
            >
              Añadir
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
}
