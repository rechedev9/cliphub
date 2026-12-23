'use client';

import { useRef, type ReactNode } from 'react';
import Link from 'next/link';
import { Loader2 } from 'lucide-react';
import type { DemoPlayer, Video } from '@/lib/api/types';
import { seriesReelIsActive, seriesReelLabel } from '@/lib/series-status';
import { SERIES_MAP_STATE, type SeriesBoardDemo, type SeriesPov } from '@/lib/produce/series-board';
import { prettyMapName } from '@/lib/format';
import { cn } from '@/lib/utils';
import { MapCover } from '@/components/brand/map-cover';
import { Button, DS_FOCUS_RING } from '@/components/ds/button';
import { Surface } from '@/components/ds/surface';

export type SeriesMapCardProps = {
  demo: SeriesBoardDemo;
  name: string;
  pov: SeriesPov | null;
  player: string | undefined;
  reel: Video | undefined;
  reelHref: string | null;
  detail: string;
  problem: string | null;
  editHref: string;
  editLabel: string;
  roster: DemoPlayer[] | null;
  onRetry: (() => void) | null;
  busy: boolean;
  onPickPlayer: (steamId: string) => void;
  onAddAgain: (file: File) => void;
};

export function seriesMapName(demo: SeriesBoardDemo, index: number): string {
  const name = demo.match ? prettyMapName(demo.match.map) : (demo.fileName ?? `Mapa ${index + 1}`);
  return demo.part === null ? name : `${name} · parte ${demo.part}`;
}

function statusOf({ demo, pov, reel }: Pick<SeriesMapCardProps, 'demo' | 'pov' | 'reel'>): { label: string; tone: string } {
  if (reel) {
    let tone = 'text-(--sp-success)';
    if (seriesReelIsActive(reel.status)) tone = 'text-(--sp-warning)';
    if (reel.status === 'failed') tone = 'text-(--sp-danger)';
    const label = seriesReelLabel(reel.status);
    return { label: label.charAt(0).toUpperCase() + label.slice(1), tone };
  }
  if (demo.state === SERIES_MAP_STATE.ready) return { label: 'Lista', tone: 'text-(--sp-success)' };
  if (demo.state === SERIES_MAP_STATE.analyzing) return { label: 'Analizando', tone: 'text-(--sp-warning)' };
  if (demo.state === SERIES_MAP_STATE.failed) return { label: 'Falló', tone: 'text-(--sp-danger)' };
  return { label: pov ? `Sin ${pov.name}` : 'Sin jugador', tone: 'text-(--sp-ink-2)' };
}

function reelLinkLabel(status: Video['status']): string {
  if (seriesReelIsActive(status)) return 'Ver el progreso';
  return status === 'failed' ? 'Ver qué pasó' : 'Ver el vídeo';
}

export function SeriesMapCard(props: SeriesMapCardProps): ReactNode {
  const { demo, name, reel, reelHref } = props;
  const status = statusOf(props);
  const usable = demo.state === SERIES_MAP_STATE.ready;
  return (
    <Surface level="z2" radius="card" className={cn('flex min-w-0 flex-1 flex-col overflow-hidden', !usable && 'border-dashed')}>
      <div className="relative h-28">
        <span aria-hidden className="absolute inset-0">
          <MapCover map={demo.match?.map ?? ''} />
        </span>
        <span aria-hidden className="absolute inset-0 bg-gradient-to-t from-black/90 via-black/40 to-black/20" />
        <span className={cn('absolute top-2.5 left-2.5 rounded border border-current bg-black/80 px-2 py-0.5 text-xs font-semibold', status.tone)}>
          {status.label}
        </span>
        <span className="absolute inset-x-2.5 bottom-2 flex items-baseline justify-between gap-2 text-white">
          <h2 className="min-w-0 truncate text-[17px] font-semibold">{name}</h2>
          {demo.match ? (
            <span className="shrink-0 font-mono text-[14px] font-semibold tabular-nums">
              {demo.match.scoreT} : {demo.match.scoreCt}
            </span>
          ) : null}
        </span>
      </div>
      <div className="flex flex-1 flex-col justify-between gap-2.5 p-3 text-xs text-(--sp-ink-2)">
        <CardBody {...props} />
        {reel && reelHref ? (
          <Button asChild variant="ghost" size="sm">
            <Link href={reelHref}>{reelLinkLabel(reel.status)}</Link>
          </Button>
        ) : null}
      </div>
    </Surface>
  );
}

function CardBody({ demo, pov, player, detail, problem, editHref, editLabel, roster, onRetry, busy, onPickPlayer, onAddAgain }: SeriesMapCardProps): ReactNode {
  const file = useRef<HTMLInputElement | null>(null);
  if (demo.state === SERIES_MAP_STATE.analyzing) {
    return (
      <p role="status" className="flex items-start gap-2">
        <Loader2 aria-hidden className="mt-0.5 size-3.5 shrink-0 animate-spin" />
        Analizando. No hace falta esperar para crear las demás.
      </p>
    );
  }
  if (demo.state === SERIES_MAP_STATE.failed) {
    return (
      <>
        <p className="wrap-anywhere">{problem ?? demo.failureReason ?? 'No se pudo analizar esta demo.'}</p>
        <input
          ref={file}
          type="file"
          accept=".dem,.zst"
          className="hidden"
          onChange={(event) => {
            const [chosen] = event.target.files ?? [];
            event.target.value = '';
            if (chosen) onAddAgain(chosen);
          }}
        />
        <Button type="button" variant="secondary" size="sm" loading={busy} onClick={() => file.current?.click()}>
          Volver a añadir la demo
        </Button>
      </>
    );
  }
  if (demo.state === SERIES_MAP_STATE.unpicked) {
    const played = pov !== null && roster?.some((entry) => entry.steamId === pov.steamId);
    return (
      <>
        <p>{problem ?? (pov && roster && !played ? `${pov.name} no jugó este mapa.` : 'Falta elegir jugador.')}</p>
        {pov && played ? (
          <Button type="button" variant="primary" size="sm" loading={busy} onClick={() => onPickPlayer(pov.steamId)}>
            Analizar con {pov.name}
          </Button>
        ) : null}
        {roster ? (
          <details>
            <summary className={cn('cursor-pointer', DS_FOCUS_RING)}>Elegir otro jugador</summary>
            <ul className="flex flex-wrap gap-1.5 pt-2">
              {roster.map((entry) => (
                <li key={entry.steamId}>
                  <Button type="button" variant="secondary" size="sm" disabled={busy} onClick={() => onPickPlayer(entry.steamId)}>
                    {entry.name}
                  </Button>
                </li>
              ))}
            </ul>
          </details>
        ) : null}
      </>
    );
  }
  return (
    <>
      <p>
        <span className="block text-[13px] font-semibold text-(--sp-ink-1)">{detail}</span>
        {player && player !== pov?.name ? `Sale ${player}` : null}
      </p>
      {problem ? (
        <p role="alert" className="text-(--sp-warning)">
          {problem}
        </p>
      ) : null}
      {onRetry ? (
        <Button type="button" variant="secondary" size="sm" onClick={onRetry}>
          Reintentar
        </Button>
      ) : null}
      <Button asChild variant="secondary" size="sm">
        <Link href={editHref}>{editLabel}</Link>
      </Button>
    </>
  );
}
