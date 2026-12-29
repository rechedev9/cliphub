'use client';

import { useId, useState, type ReactNode } from 'react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { ChevronRight } from 'lucide-react';
import { SongPickerDialog } from '@/components/clips/song-picker-dialog';
import { CinematicActions, CinematicMedia, useCinematicRun } from '@/components/produce/cinematic-run';
import { Button, DS_FOCUS_RING } from '@/components/ds/button';
import { CreationLayout } from '@/components/ds/creation-layout';
import { SegmentedControl } from '@/components/ds/segmented-control';
import { Select } from '@/components/ds/select';
import { Surface } from '@/components/ds/surface';
import { Switch } from '@/components/ds/switch';
import { humanErrorText } from '@/lib/human-error';
import {
  accentsIn,
  CINEMATIC_CAMERA_LABEL,
  CINEMATIC_CAMERAS,
  CINEMATIC_ERRORS,
  CINEMATIC_INTENSITIES,
  cinematicNotices,
  fetchCinematicPlan,
  frameClock,
  parseCinematicSong,
  type CinematicCamera,
  type CinematicIntensity,
  type CinematicOptions,
  type CinematicPlan,
  type CinematicSong,
} from '@/lib/produce/cinematic';
import { studioQueryKeys } from '@/lib/studio-query/query-keys';
import { cn } from '@/lib/utils';

const SONG_KEY = 'studio.cinematic.song';

const CAMERA_CLASS: Readonly<Record<CinematicCamera, string>> = {
  pov: 'bg-chart-5',
  frontal: 'bg-chart-1',
  hombro: 'bg-chart-7',
  contraplano: 'bg-chart-2',
};

const INTENSITY_LABEL: Readonly<Record<CinematicIntensity, string>> = { suave: 'Suave', media: 'Media', fuerte: 'Fuerte' };

function rememberedSong(): CinematicSong | null {
  try {
    return parseCinematicSong(localStorage.getItem(SONG_KEY));
  } catch {
    return null;
  }
}

function rememberSong(song: CinematicSong | null): void {
  try {
    if (song === null) localStorage.removeItem(SONG_KEY);
    else localStorage.setItem(SONG_KEY, JSON.stringify(song));
  } catch {
    return;
  }
}

type CinematicPlannerProps = { jobId: string; stepper: ReactNode; topBanner: ReactNode };

export function CinematicPlanner({ jobId, stepper, topBanner }: CinematicPlannerProps): ReactNode {
  const ids = useId();
  const [song, setSong] = useState<CinematicSong | null>(rememberedSong);
  const [songOpen, setSongOpen] = useState(false);
  const [look, setLook] = useState<Omit<CinematicOptions, 'songId'>>({ round: null, intensity: 'media', cards: true, counter: false });
  const options: CinematicOptions = { ...look, songId: song?.id ?? null };
  const query = useQuery({
    queryKey: studioQueryKeys.demos.cinematicPlan(jobId, options),
    queryFn: ({ signal }) => fetchCinematicPlan(jobId, { ...options, signal }),
    placeholderData: keepPreviousData,
    retry: false,
  });
  const proposal = query.data;
  const round = look.round ?? proposal?.plan.round ?? null;
  const control = useCinematicRun({ jobId, options, round, plan: proposal?.plan });
  const chooseSong = (next: CinematicSong | null): void => {
    setSong(next);
    rememberSong(next);
    setSongOpen(false);
  };

  let planState: 'loading' | 'error' | 'ready' = 'loading';
  if (query.isError) planState = 'error';
  else if (proposal !== undefined) planState = 'ready';

  let scheme: ReactNode;
  if (query.isError) {
    scheme = (
      <Surface role="alert" className="flex flex-col items-start gap-3 p-4">
        <p className="text-sm text-(--sp-ink-1)">
          {humanErrorText({ error: query.error, lead: 'No se pudo preparar la Cinemática.', codes: CINEMATIC_ERRORS })}
        </p>
        <Button type="button" variant="secondary" onClick={() => void query.refetch()}>Reintentar</Button>
      </Surface>
    );
  } else if (proposal === undefined) {
    scheme = (
      <div role="status" aria-label="Preparando el plan" className="h-64 animate-pulse rounded-[var(--sp-radius-card)] bg-(--sp-surface-card)" />
    );
  } else {
    scheme = <PlanScheme plan={proposal.plan} updating={query.isPlaceholderData} />;
  }

  return (
    <>
      <CreationLayout
        stepper={stepper}
        banner={topBanner}
        stageShape="landscape"
        stage={
          <div className="flex min-w-0 flex-col gap-4">
            <CinematicMedia jobId={jobId} active={control.active} video={control.video} preview={control.preview} />
            {scheme}
          </div>
        }
        actions={<CinematicActions planState={planState} round={round} control={control} />}
      >
        <Surface level="z2" radius="card" className="flex flex-col gap-5 p-4">
          <div className="flex flex-col gap-1">
            <h1 className="text-[18px] font-semibold text-(--sp-ink-1)">Prepara tu Cinemática</h1>
            <p className="text-xs leading-relaxed text-(--sp-ink-2)">
              Una ronda con el POV del jugador y cámaras externas, montada al ritmo de la música.
            </p>
          </div>
          <label className="flex flex-col gap-1.5 text-[13px] text-(--sp-ink-2)">
            Ronda
            <Select
              value={proposal === undefined ? '' : (look.round ?? proposal.plan.round)}
              disabled={proposal === undefined}
              onChange={(event) => setLook({ ...look, round: Number(event.target.value) })}
            >
              {proposal === undefined ? (
                <option value="">{query.isError ? 'Sin rondas' : 'Cargando rondas'}</option>
              ) : (
                proposal.rounds.map(({ round, bajas }) => (
                  <option key={round} value={round}>{`Ronda ${round} · ${bajas} ${bajas === 1 ? 'baja' : 'bajas'}`}</option>
                ))
              )}
            </Select>
          </label>
          <div className="flex flex-col gap-1.5">
            <span className="text-[13px] text-(--sp-ink-2)">Música</span>
            <p className="truncate text-sm text-(--sp-ink-1)" title={song?.title}>{song?.title ?? 'Sin música'}</p>
            <div className="flex flex-wrap gap-2">
              <Button type="button" variant="secondary" onClick={() => setSongOpen(true)}>Elegir música</Button>
              {song ? <Button type="button" variant="ghost" onClick={() => chooseSong(null)}>Quitar</Button> : null}
            </div>
          </div>
          <div className="flex flex-col items-start gap-1.5">
            <span className="text-[13px] text-(--sp-ink-2)">Intensidad de los efectos</span>
            <SegmentedControl
              aria-label="Intensidad de los efectos"
              value={look.intensity}
              onValueChange={(intensity) => setLook({ ...look, intensity })}
              options={CINEMATIC_INTENSITIES.map((value) => ({ value, label: INTENSITY_LABEL[value] }))}
            />
          </div>
          <div className="flex items-center justify-between gap-3">
            <span id={`${ids}-cards`} className="text-[13px] text-(--sp-ink-1)">Rótulos de inicio y cierre</span>
            <Switch checked={look.cards} onCheckedChange={(cards) => setLook({ ...look, cards })} aria-labelledby={`${ids}-cards`} />
          </div>
          <div className="flex items-center justify-between gap-3">
            <span id={`${ids}-counter`} className="text-[13px] text-(--sp-ink-1)">Contador de bajas</span>
            <Switch checked={look.counter} onCheckedChange={(counter) => setLook({ ...look, counter })} aria-labelledby={`${ids}-counter`} />
          </div>
        </Surface>
      </CreationLayout>
      <SongPickerDialog
        open={songOpen}
        onOpenChange={setSongOpen}
        onChoose={(id, title) => chooseSong({ id, title })}
        selectedSongId={song?.id ?? null}
        duration={proposal ? proposal.plan.totalFrames / proposal.plan.fps : undefined}
      />
    </>
  );
}

function PlanScheme({ plan, updating }: { plan: CinematicPlan; updating: boolean }): ReactNode {
  const percent = (frames: number): string => `${(frames / plan.totalFrames) * 100}%`;
  const place = (from: number, to: number) => ({ left: percent(from), width: percent(to - from) });
  const notices = cinematicNotices(plan);
  const shots = plan.planos.length === 1 ? 'Ver el plano' : `Ver los ${plan.planos.length} planos`;
  return (
    <Surface aria-busy={updating} className={cn('flex flex-col gap-5 p-4 transition-opacity duration-150', updating && 'opacity-60')}>
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-[15px] font-semibold text-(--sp-ink-1)">Esquema del vídeo</h2>
        <p className="text-[13px] text-(--sp-ink-2) tabular-nums">
          {frameClock(plan.totalFrames, plan.fps)} · {Math.round(plan.bpm)} BPM
        </p>
      </div>

      <div aria-hidden className="flex flex-col gap-1.5">
        <div className="relative h-10 overflow-hidden rounded-[var(--sp-radius-control)]">
          {plan.planos.map((plano) => (
            <span
              key={plano.frameStart}
              className={cn('absolute inset-y-0 border-r border-(--sp-surface-card)', CAMERA_CLASS[plano.camera])}
              style={place(plano.frameStart, plano.frameEnd)}
            />
          ))}
          {plan.accents.map((accent) => (
            <span key={accent.frame} className="absolute inset-y-0 w-0.5 bg-(--sp-ink-1)" style={{ left: percent(accent.frame) }} />
          ))}
        </div>
        {plan.cards.length > 0 ? (
          <div className="relative h-1.5">
            {plan.cards.map((card) => (
              <span key={card.kind} className="absolute inset-y-0 rounded-full bg-(--sp-ink-2)" style={place(card.frameStart, card.frameEnd)} />
            ))}
          </div>
        ) : null}
      </div>
      <ul className="flex flex-wrap gap-x-4 gap-y-1.5 text-xs text-(--sp-ink-2)">
        {CINEMATIC_CAMERAS.filter((camera) => plan.planos.some((plano) => plano.camera === camera)).map((camera) => (
          <li key={camera} className="flex items-center gap-1.5">
            <span aria-hidden className={cn('size-2.5 rounded-xs', CAMERA_CLASS[camera])} />
            {CINEMATIC_CAMERA_LABEL[camera]}
          </li>
        ))}
        <li className="flex items-center gap-1.5"><span aria-hidden className="h-3 w-0.5 bg-(--sp-ink-1)" />Baja</li>
        {plan.cards.length > 0 ? (
          <li className="flex items-center gap-1.5"><span aria-hidden className="h-1.5 w-3 rounded-full bg-(--sp-ink-2)" />Rótulo</li>
        ) : null}
      </ul>

      {notices.length > 0 ? (
        <ul className="flex flex-col gap-1 text-[13px] text-(--sp-ink-2)">
          {notices.map((notice) => <li key={notice}>{notice}</li>)}
        </ul>
      ) : null}

      <details className="group/plans">
        <summary
          className={cn(
            'flex min-h-7 w-fit cursor-pointer list-none items-center gap-1.5 rounded-[var(--sp-radius-control)] text-[13px] text-(--sp-ink-1) [&::-webkit-details-marker]:hidden',
            DS_FOCUS_RING,
          )}
        >
          <ChevronRight aria-hidden className="size-3.5 transition-transform duration-150 group-open/plans:rotate-90" />
          {shots}
        </summary>
        <ol aria-label="Planos" className="mt-2 divide-y divide-(--sp-hairline) text-[13px]">
          {plan.planos.map((plano) => (
            <li key={plano.frameStart} className="grid grid-cols-[3.5rem_6.5rem_minmax(0,1fr)] gap-3 py-2">
              <span className="text-(--sp-ink-3) tabular-nums">{frameClock(plano.frameStart, plan.fps)}</span>
              <span className="text-(--sp-ink-1)">{CINEMATIC_CAMERA_LABEL[plano.camera]}</span>
              <span className="flex min-w-0 flex-col gap-0.5 text-(--sp-ink-2)">
                {plano.change ? <span className="break-words">{plano.change}</span> : null}
                {accentsIn(plan, plano).map((accent) => (
                  <span key={accent.frame} className="break-words tabular-nums">
                    {`${frameClock(accent.frame, plan.fps)} · Mata a ${accent.victims.join(', ')}`}
                  </span>
                ))}
              </span>
            </li>
          ))}
        </ol>
      </details>

      {plan.cards.length > 0 ? (
        <ul aria-label="Rótulos" className="flex flex-col gap-1 text-[13px] text-(--sp-ink-2)">
          {plan.cards.map((card) => {
            const copy = [card.title, card.subtitle].filter(Boolean).join(' · ');
            return <li key={card.kind} className="break-words">{card.kind === 'opening' ? `Rótulo de inicio: ${copy}` : `Rótulo de cierre: ${copy}`}</li>;
          })}
        </ul>
      ) : null}
    </Surface>
  );
}
