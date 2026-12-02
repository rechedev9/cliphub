'use client';

import { useId, type ReactNode } from 'react';
import Link from 'next/link';
import { Play } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { LoadingText } from '@/components/ui/loading-text';
import { focusedReplayHref } from '@/lib/analysis/replay-link';
import {
  FULL_DEMO_CAMERA_DEFAULT, FULL_DEMO_CAMERA_MAX, withFullDemoCameraAuto, withFullDemoCameraSelection, withFullDemoSecondCamera,
  type FullDemoCameraCandidates, type FullDemoDocument, type FullDemoOptions,
} from '@/lib/full-demo-plan';
import { FULL_DEMO_CAMERA_LABEL, FULL_DEMO_CAMERA_NOTE, cameraSummaryText } from '@/lib/produce/full-demo-brief';
import {
  cameraEmptyReason, cameraOmittedText, effectiveCameraSelection, isAutoCameraSelection, visibleCameraCandidates,
} from '@/lib/produce/full-demo-camera';
import { FullDemoFold, FullDemoToggle } from './full-demo-fields';

export type FullDemoSecondCameraProps = {
  options: FullDemoOptions;
  document: FullDemoDocument | null;
  candidates: FullDemoCameraCandidates | null;
  loading: boolean;
  loadError: string | null;
  libraryMatchId: string | null;
  omitted: readonly string[];
  onChange: (value: FullDemoOptions) => void;
  onRetryLoad: () => void;
};

export function FullDemoSecondCamera({ options, document, candidates, loading, loadError, libraryMatchId, omitted, onChange, onRetryLoad }: FullDemoSecondCameraProps): ReactNode {
  const noteId = useId();
  const camera = options.second_camera;
  const enabled = camera?.enabled === true;
  const max = camera?.max_windows || FULL_DEMO_CAMERA_DEFAULT;
  const status = candidates?.status ?? null;
  const choices = status === 'ready' ? visibleCameraCandidates(candidates?.candidates ?? [], options.rounds) : [];
  const selected = effectiveCameraSelection(choices, camera);
  const allIds = choices.map((choice) => choice.id);
  const atLimit = selected.size >= FULL_DEMO_CAMERA_MAX;
  const isAuto = choices.length > 0 && isAutoCameraSelection({ choices, selected, max: FULL_DEMO_CAMERA_DEFAULT });
  const foldValue = cameraSummaryText({ enabled, max, status, loading, total: choices.length, selectedCount: selected.size });

  function toggleMoment(id: string, checked: boolean): void {
    const next = new Set(selected);
    if (checked) {
      if (next.size >= FULL_DEMO_CAMERA_MAX) return;
      next.add(id);
    } else {
      next.delete(id);
    }
    onChange(withFullDemoCameraSelection(options, { selected: [...next], allIds }));
  }

  return <FullDemoFold title={FULL_DEMO_CAMERA_LABEL} value={foldValue}>
    <div className="grid min-w-0">
      <FullDemoToggle label="Incluir segunda cámara" value={enabled} describedBy={noteId} onChange={(next) => onChange(withFullDemoSecondCamera(options, next))} />
      <p id={noteId} className="pl-7 text-meta text-fg-3">{FULL_DEMO_CAMERA_NOTE}</p>
    </div>
    {enabled ? <>
      {loading ? <LoadingText spinner>Analizando las bajas de la partida…</LoadingText> : null}
      {!loading && loadError ? <div role="alert" className="flex flex-wrap items-center gap-3 text-body-sm text-destructive">
        <span>{loadError}</span>
        <Button type="button" variant="secondary" size="sm" onClick={onRetryLoad}>Reintentar</Button>
      </div> : null}
      {!loading && !loadError && status === 'unavailable' ? (
        <p className="text-body-sm text-fg-2">No se han podido leer los movimientos de los enemigos en esta demo, así que el vídeo sale sin segunda cámara.</p>
      ) : null}
      {!loading && !loadError && status === 'ready' && choices.length === 0 ? (
        <p className="text-body-sm text-fg-2">{cameraEmptyReason(document)}</p>
      ) : null}
      {!loading && !loadError && status === 'ready' && choices.length > 0 ? <>
        <div className="flex min-w-0 flex-wrap items-center justify-between gap-2 border-t border-border-subtle pt-3 text-body-sm">
          <p className="text-fg-2">
            <span className="font-semibold text-fg-1">{selected.size}</span> de {choices.length} {choices.length === 1 ? 'momento elegido' : 'momentos elegidos'}
            {choices.length > FULL_DEMO_CAMERA_MAX ? ` · máx. ${FULL_DEMO_CAMERA_MAX}` : ' · 1 por ronda'}
          </p>
          <div className="flex flex-wrap items-center gap-2">
            {!isAuto ? <Button type="button" variant="secondary" size="sm" onClick={() => onChange(withFullDemoCameraAuto(options, FULL_DEMO_CAMERA_DEFAULT))}>
              Elegir mejores ({Math.min(FULL_DEMO_CAMERA_DEFAULT, choices.length)})
            </Button> : null}
            {selected.size > 0 ? <Button type="button" variant="ghost" size="sm" onClick={() => onChange(withFullDemoCameraSelection(options, { selected: [], allIds }))}>
              Desmarcar todos
            </Button> : null}
          </div>
        </div>
        <ul className="flex min-w-0 flex-col gap-1.5" aria-label="Momentos disponibles para la segunda cámara">
          {choices.map((choice) => {
            const checked = selected.has(choice.id);
            const disabled = !checked && atLimit;
            return <li key={choice.id} className={`flex min-w-0 items-center gap-3 rounded-xl border px-3 py-2 transition-colors ${checked ? 'border-format-full/50 bg-format-full/8' : 'border-border-subtle'}`}>
              <label className="flex min-w-0 flex-1 cursor-pointer items-start gap-3 has-[:disabled]:cursor-not-allowed has-[:disabled]:opacity-50">
                <input type="checkbox" className="mt-0.5 size-4 shrink-0 accent-format-full" checked={checked} disabled={disabled}
                  aria-label={`Ronda ${choice.round}, ${choice.enemy}, ${choice.time}`}
                  onChange={(event) => toggleMoment(choice.id, event.target.checked)} />
                <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                  <span className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5 text-body-sm">
                    <span className="font-semibold text-fg-1">Ronda {choice.round} · {choice.time}</span>
                    <span className="truncate text-fg-2">vs {choice.enemy}</span>
                    {choice.recommended ? <Badge variant="outline" className="text-meta text-fg-2">Recomendada</Badge> : null}
                  </span>
                  {choice.details.length > 0 ? <span className="text-meta text-fg-3">{choice.details.join(' · ')}</span> : null}
                  {omitted.includes(choice.id) ? <span className="text-meta text-warning">{cameraOmittedText(choice.id)}</span> : null}
                </span>
              </label>
              {libraryMatchId ? <Link
                href={focusedReplayHref({ refs: [{ matchId: libraryMatchId, round: choice.round, tick: choice.start_tick }], title: `Ronda ${choice.round} · ${choice.enemy}`, steamId: choice.enemy_steamid64 })}
                className="inline-flex min-h-9 shrink-0 items-center gap-1 rounded-md px-2 text-meta font-semibold text-fg-2 transition-colors hover:bg-surface-3 hover:text-fg-1 focus-visible:outline-2 focus-visible:outline-ring"
                title="Ver los 5 s previos en el Replay 2D">
                <Play aria-hidden className="size-3.5" />
                Replay
              </Link> : null}
            </li>;
          })}
        </ul>
        {selected.size === 0 ? <p className="text-body-sm text-fg-2">No hay ningún momento marcado: el vídeo saldrá sin segunda cámara.</p> : null}
        {atLimit && choices.length > FULL_DEMO_CAMERA_MAX ? <p className="text-meta text-fg-3">Has llegado al máximo de {FULL_DEMO_CAMERA_MAX} momentos. Desmarca uno para elegir otro.</p> : null}
      </> : null}
    </> : null}
  </FullDemoFold>;
}
