'use client';

import { useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { AlertTriangle, ChevronLeft, SearchX, Unplug, Users } from 'lucide-react';
import { api } from '@/lib/api';
import type { Match, Play } from '@/lib/api/types';
import { jobAsksStudioRestart, jobFailureTitle, jobOffersRetry, parseFailureReason } from '@/lib/api/failure-reason';
import { HUB_ROW_STAGE, matchRowStage, type HubRowStage } from '@/lib/clips/hub';
import { flowHref, parseRoundsParam, parseVideoEditParam, PRODUCE_FORMAT, PRODUCE_QUERY, seriesHref, type ProduceFormat } from '@/lib/clips/routes';
import { classifyFullDemoLoadFailure, fullDemoEmptyState, type FullDemoLoadFailure } from '@/lib/full-demo';
import { FULL_DEMO_CAPTURE_VARIANT } from '@/lib/full-demo-plan';
import {
  MATCH_PLAYS_ANALYZING_DESCRIPTION,
  MATCH_PLAYS_ANALYZING_TITLE,
  MATCH_PLAYS_EMPTY_DESCRIPTION,
  MATCH_PLAYS_EMPTY_TITLE,
} from '@/lib/match-plays-empty';
import { startPollLoop } from '@/lib/poll-loop';
import {
  FLOW_TITLE,
  LONG_VIDEO_KIND_LABEL,
  PRODUCE_MATCH_MISSING,
  PRODUCE_MATCH_NO_POV,
  PRODUCE_PICK_POV_CTA,
  PRODUCE_POLL_ERROR,
  PRODUCE_POLL_OFFLINE,
  PRODUCE_SUMMARY_NO_KILLS,
} from '@/lib/produce/copy';
import { LONG_VIDEO_KIND, longVideoKind, longVideoKindHref, longVideoKinds, parseHorizontalParam } from '@/lib/produce/long-video-kind';
import { isSeriesId } from '@/lib/series-status';
import { cn } from '@/lib/utils';
import {
  serverShellActivitySnapshot,
  shellActivitySnapshot,
  subscribeToShellActivity,
} from '@/lib/shell-activity';
import { RetryMatchButton } from '@/components/produce/retry-match-button';
import { RestartStudioButton } from '@/components/shell/restart-studio-button';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { StudioBackLink } from '@/components/studio/back-link';
import { EmptyState } from '@/components/records/empty-state';
import { CreateFlowSteps } from '@/components/studio/create-flow-steps';
import { FORMAT_TONE } from '@/components/studio/format-tone';
import { ShortProducer } from '@/components/produce/short-producer';
import { FullPovProducer } from '@/components/produce/full-pov-producer';
import { LongVideoKindSwitch } from '@/components/produce/long-video-kind-switch';
import { useProduceBack } from '@/components/produce/use-produce-back';
import { useShortEditSeed } from '@/hooks/use-short-edit-seed';
import { useHorizontalDraft } from '@/hooks/use-horizontal-draft';

const FAST_POLL_MS = 1500;
const IDLE_POLL_MS = 10000;
/** The "Diagnósticos" section of Ajustes, where sharing diagnostics is toggled. */
const DIAGNOSTICS_SETTINGS_HREF = '/settings#telemetry-settings-title';

type RecapFailure = Exclude<FullDemoLoadFailure, null> | null;

export type ProducePageQuery = Record<string, string | string[] | undefined>;

/** Client body of one flow's producer; the server `page.tsx` fixes the format and names the tab. */
export function ProducePage({ id, format, query }: { id: string; format: ProduceFormat; query: ProducePageQuery }): ReactNode {
  const series = query[PRODUCE_QUERY.series];
  const seriesId = typeof series === 'string' && isSeriesId(series) ? series : null;
  const focusRounds = parseRoundsParam(query[PRODUCE_QUERY.rounds]);
  const videoEdit = parseVideoEditParam(query);
  // A Full Demo version reopens its plan inside its own producer; Shorts and resúmenes need their settings first.
  const shortEdit = useShortEditSeed(id, videoEdit?.variant === FULL_DEMO_CAPTURE_VARIANT ? null : videoEdit);
  // Crear horizontal: the summary producer starts from a Short's plays; Editar wins when both are asked.
  const horizontal = useHorizontalDraft(id, format === PRODUCE_FORMAT.full && videoEdit === null ? parseHorizontalParam(query) : null);
  const router = useRouter();

  const [match, setMatch] = useState<Match | null>(null);
  const [plays, setPlays] = useState<Play[]>([]);
  const [shortPlanJobId, setShortPlanJobId] = useState<string | null>(null);
  const [rounds, setRounds] = useState<Play[]>([]);
  const [deathPlays, setDeathPlays] = useState<Play[]>([]);
  const [recapFailure, setRecapFailure] = useState<RecapFailure>(null);
  const [loaded, setLoaded] = useState(false);
  const [loadFailure, setLoadFailure] = useState<FullDemoLoadFailure>(null);
  /** Last tick failed while a partida is already on screen: a banner, not an empty state. */
  const [pollError, setPollError] = useState<FullDemoLoadFailure>(null);
  /** The last partida the API confirmed; a failing tick must keep it on screen. */
  const matchRef = useRef<Match | null>(null);
  /** The death plan is fixed once parsed: after a non-empty list, polls stop asking for it. */
  const deathsLoadedRef = useRef(false);

  const activity = useSyncExternalStore(subscribeToShellActivity, shellActivitySnapshot, serverShellActivitySnapshot);
  const recBusy = activity.jobs.some((job) => job.stage === 'recording');
  const { stepTargets } = useProduceBack({ jobId: id, format, seriesId });

  useEffect(() => {
    let active = true;
    deathsLoadedRef.current = false;
    setDeathPlays([]);
    const stop = startPollLoop({
      tick: async () => {
        // One wave: the client shares this beat's status and kill-plan reads
        // across the three calls, so asking for everything at once costs one
        // status request plus one document wave instead of a waterfall.
        const [matchResult, planResult, recapResult, deathsResult] = await Promise.allSettled([
          api.getMatch(id),
          api.findClips(id),
          api.findRecapClips(id),
          format === PRODUCE_FORMAT.short && !deathsLoadedRef.current ? api.findDeathClips(id) : Promise.resolve(null),
        ]);
        if (!active) return 'idle';
        if (matchResult.status === 'rejected') {
          // A transient tick must not wipe a loaded partida: only a definitive
          // `null` from the API (handled below) turns this into "no encontrada".
          const failure = classifyFullDemoLoadFailure(matchResult.reason);
          if (matchRef.current === null) setLoadFailure(failure);
          else setPollError(failure);
          setLoaded(true);
          return 'idle';
        }
        const nextMatch = matchResult.value;
        matchRef.current = nextMatch;
        setMatch(nextMatch);
        setLoadFailure(null);
        setPollError(null);
        if (!nextMatch || matchRowStage(nextMatch.status) !== HUB_ROW_STAGE.ready) {
          setPlays([]);
          setDeathPlays([]);
          deathsLoadedRef.current = false;
          setRounds([]);
          setRecapFailure(null);
          setLoaded(true);
          // `scanned` never advances without a POV pick, so only a real parse polls fast.
          return nextMatch !== null && matchRowStage(nextMatch.status) === HUB_ROW_STAGE.parsing ? 'fast' : 'idle';
        }
        // findClips shares getMatch's status and plan reads, so a plan failure
        // already rejected getMatch above; a rejected plan result cannot reach here.
        const nextPlays = planResult.status === 'fulfilled' ? planResult.value : [];
        // Only a non-empty list replaces the last one, so a blip never drops a death-reel selection.
        const nextDeaths = deathsResult.status === 'fulfilled' ? deathsResult.value : null;
        setPlays(nextPlays);
        if (nextDeaths !== null && nextDeaths.length > 0) {
          setDeathPlays(nextDeaths);
          deathsLoadedRef.current = true;
        }
        if (nextPlays.length > 0 || deathsLoadedRef.current) setShortPlanJobId(id);
        let recapPending = false;
        if (recapResult.status === 'fulfilled') {
          setRounds(recapResult.value);
          setRecapFailure(null);
          recapPending = recapResult.value.length === 0;
        } else {
          setRounds([]);
          setRecapFailure(classifyFullDemoLoadFailure(recapResult.reason));
        }
        setLoaded(true);
        return recapPending && format === PRODUCE_FORMAT.full && (nextMatch.povPlayers?.length ?? 0) < 2 ? 'fast' : 'idle';
      },
      fastMs: FAST_POLL_MS,
      idleMs: IDLE_POLL_MS,
    });
    return () => {
      active = false;
      stop();
    };
  }, [id, format]);

  if (!loaded) return <ProduceLoading format={format} seriesId={seriesId} />;

  const backHref = seriesId ? seriesHref(seriesId, format) : flowHref(format);
  const backLabel = seriesId ? 'Serie' : FLOW_TITLE[format];

  if (!match) {
    const empty = matchEmptyState(loadFailure);
    return (
      <div className="measure-work flex flex-col gap-8">
        <StudioBackLink href={backHref}>{backLabel}</StudioBackLink>
        <EmptyState
          icon={empty.icon}
          title={empty.title}
          description={empty.description}
          actions={<ExitButton href={backHref}>{backLabel}</ExitButton>}
        />
      </div>
    );
  }

  const stage = matchRowStage(match.status);
  // Several players make a 16:9 best-moments video, not a full match from one POV.
  const povCount = match.povPlayers?.length ?? 0;
  const multiPov = povCount > 1;
  const kind = longVideoKind(povCount, query[PRODUCE_QUERY.video]);
  const kinds = format === PRODUCE_FORMAT.full && stage === HUB_ROW_STAGE.ready ? longVideoKinds(povCount) : [];
  const chooseKind = (next: typeof kind): void => router.replace(longVideoKindHref({ jobId: id, kind: next, query }), { scroll: false });
  let body: ReactNode;
  if (stage === HUB_ROW_STAGE.unpicked) {
    body = (
      <EmptyState
        icon={Users}
        title={PRODUCE_MATCH_NO_POV.title}
        description={PRODUCE_MATCH_NO_POV.description}
        actions={
          <>
            <Button className={FORMAT_TONE[format].fill} onClick={() => router.push(flowHref(format, { job: id }))}>{PRODUCE_PICK_POV_CTA}</Button>
            <ExitButton href={backHref} variant="outline">{backLabel}</ExitButton>
          </>
        }
      />
    );
  } else if (stage === HUB_ROW_STAGE.failed) {
    body = (
      <EmptyState
        icon={AlertTriangle}
        title={jobFailureTitle(match.failureReason)}
        description={parseFailureReason(match.failureReason, { job: true }).message}
        actions={
          <>
            {jobOffersRetry(match.failureReason) ? <RetryMatchButton jobId={id} /> : null}
            {jobAsksStudioRestart(match.failureReason) ? <RestartStudioButton /> : null}
            <ExitButton href={backHref} variant="outline">{backLabel}</ExitButton>
            <Button variant="outline" onClick={() => router.push(DIAGNOSTICS_SETTINGS_HREF)}>
              Abrir Ajustes
            </Button>
          </>
        }
      />
    );
  } else if (stage === HUB_ROW_STAGE.parsing) {
    body = (
      <EmptyState
        icon={SearchX}
        title={MATCH_PLAYS_ANALYZING_TITLE}
        description={MATCH_PLAYS_ANALYZING_DESCRIPTION}
        note={
          <span className="inline-flex items-center gap-2">
            <span className={cn('studio-spinner', FORMAT_TONE[format].text)} aria-hidden />
            Analizando jugadas{match.player ? ` de ${match.player}` : ''}
          </span>
        }
        actions={
          <ExitButton href={backHref} variant="outline">{backLabel}</ExitButton>
        }
      />
    );
  } else if (format === PRODUCE_FORMAT.full && kind === LONG_VIDEO_KIND.match) {
    body = (
      <FullPovProducer active matchId={id} match={match} rounds={rounds} recapFailure={recapFailure}
        recBusy={recBusy} seriesId={seriesId} selectedRounds={focusRounds} edit={videoEdit?.variant === FULL_DEMO_CAPTURE_VARIANT ? videoEdit : null} />
    );
  } else {
    const shortUnavailable = plays.length === 0 && deathPlays.length === 0;
    const onePlayerSummary = format === PRODUCE_FORMAT.full && !multiPov;
    body = (
      <>
        {shortUnavailable && onePlayerSummary ? (
          <EmptyState icon={SearchX} title={PRODUCE_SUMMARY_NO_KILLS.title} description={PRODUCE_SUMMARY_NO_KILLS.description}
            actions={<>
              <Button className={FORMAT_TONE[format].fill} onClick={() => chooseKind(LONG_VIDEO_KIND.match)}>{LONG_VIDEO_KIND_LABEL.partida}</Button>
              <ExitButton href={backHref} variant="outline">{backLabel}</ExitButton>
            </>} />
        ) : null}
        {shortUnavailable && !onePlayerSummary ? (
          <EmptyState icon={SearchX} title={MATCH_PLAYS_EMPTY_TITLE}
            description={MATCH_PLAYS_EMPTY_DESCRIPTION} actions={<ExitButton href={backHref}>{backLabel}</ExitButton>} />
        ) : null}
        {shortEdit.status === 'failed' ? (
          <p role="alert" className="text-body-sm text-warning">No se pudo abrir esa versión del vídeo: el productor empieza con la selección habitual.</p>
        ) : null}
        {horizontal.status === 'failed' ? (
          <p role="alert" className="text-body-sm text-warning">No se pudo preparar el horizontal de ese Short: el productor empieza con la selección habitual.</p>
        ) : null}
        {/* Mounted through an empty poll so a blip never drops the user's selection. */}
        {shortPlanJobId === id && shortEdit.status !== 'loading' && horizontal.status !== 'loading' ? (
          <div hidden={shortUnavailable} className={shortUnavailable ? 'hidden' : 'flex flex-1 flex-col'}>
            <ShortProducer key={id} matchId={id} match={match} plays={plays} deathPlays={deathPlays} seriesId={seriesId} focusRounds={focusRounds} editSeed={shortEdit.seed}
              horizontal={horizontal.draft} format={format === PRODUCE_FORMAT.full ? 'landscape-16x9' : 'short-9x16'} />
          </div>
        ) : null}
      </>
    );
  }

  // A failed demo has nothing left to prepare: no stepper claiming a step.
  const producible = stage !== HUB_ROW_STAGE.failed;
  return (
    <div data-produce-workspace="" data-full-demo-workspace={format === PRODUCE_FORMAT.full ? '' : undefined}
      className="flex min-h-[calc(100dvh-7rem)] w-full flex-col">
      <StudioBackLink href={backHref}>{backLabel}</StudioBackLink>
      {producible ? (
        <div className="mb-2">
          <CreateFlowSteps flow={format} step={workflowStep(stage)} targets={stepTargets} />
        </div>
      ) : null}
      <div className="flex flex-1 flex-col gap-3 pt-2">
        {pollError !== null ? (
          <p
            role="alert"
            className="flex items-center gap-2.5 border border-warning/40 bg-warning/10 px-4 py-3 text-body-sm text-warning"
          >
            <AlertTriangle className="size-4 shrink-0" aria-hidden />
            {pollError === 'offline' ? PRODUCE_POLL_OFFLINE : PRODUCE_POLL_ERROR}
          </p>
        ) : null}
        {kinds.length > 1 ? <LongVideoKindSwitch kinds={kinds} value={kind} onChange={chooseKind} /> : null}
        {body}
      </div>
    </div>
  );
}

/** Leaves the producer for the flow's demo list or the series, named after where it goes. */
function ExitButton({ href, variant, children }: { href: string; variant?: 'outline'; children: ReactNode }): ReactNode {
  return (
    <Button variant={variant} asChild>
      <Link href={href}><ChevronLeft aria-hidden />{children}</Link>
    </Button>
  );
}

/** A scanned demo is picking its POV; the rest are preparing. Failed demos show no stepper. */
function workflowStep(stage: HubRowStage): number {
  if (stage === HUB_ROW_STAGE.unpicked) return 1;
  return 2;
}

function matchEmptyState(failure: FullDemoLoadFailure): { icon: typeof SearchX; title: string; description: string } {
  if (failure === 'offline') return { icon: Unplug, ...fullDemoEmptyState(failure) };
  if (failure === 'error') return { icon: AlertTriangle, ...fullDemoEmptyState(failure) };
  return { icon: SearchX, ...PRODUCE_MATCH_MISSING };
}

/** The page before its match loads. The back link and stepper are already known, so they stay put when it arrives. */
export function ProduceLoading({ format, seriesId }: { format: ProduceFormat; seriesId: string | null }): ReactNode {
  return (
    <div className="flex min-h-[calc(100dvh-7rem)] w-full flex-col">
      <StudioBackLink href={seriesId ? seriesHref(seriesId, format) : flowHref(format)}>{seriesId ? 'Serie' : FLOW_TITLE[format]}</StudioBackLink>
      <div className="mb-2">
        <CreateFlowSteps flow={format} step={2} />
      </div>
      <div className="flex flex-1 flex-col gap-3 pt-2">
        <LoadingState />
      </div>
    </div>
  );
}

function LoadingState(): ReactNode {
  return (
    <div className="flex flex-col gap-6" role="status" aria-label="Cargando la partida">
      <Skeleton className="h-9 w-64" />
      <div className="grid items-start gap-6 @[56rem]/content:grid-cols-[minmax(0,1fr)_320px]">
        <div className="flex flex-col gap-4">
          <Skeleton className="h-8 w-72" />
          <div className="flex flex-col gap-px overflow-hidden border border-border">
            {[0, 1, 2, 3].map((i) => (
              <Skeleton key={i} className="h-[86px] w-full" />
            ))}
          </div>
        </div>
        <div className="flex flex-col gap-3">
          <Skeleton className="mx-auto h-[302px] w-[170px]" />
          <Skeleton className="h-20" />
          <Skeleton className="h-20" />
        </div>
      </div>
    </div>
  );
}
