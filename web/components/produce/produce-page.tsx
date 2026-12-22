'use client';

import { useEffect, useRef, useState, type ReactNode } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import { AlertTriangle, ChevronLeft, Loader2, SearchX, Unplug, Users } from 'lucide-react';
import { api } from '@/lib/api';
import type { Match, Play } from '@/lib/api/types';
import { jobFailureTitle, parseFailureReason } from '@/lib/api/failure-reason';
import { HUB_ROW_STAGE, matchRowStage, type HubRowStage } from '@/lib/clips/hub';
import {
  flowHref,
  parseRoundsParam,
  parseVideoEditParam,
  PRODUCE_FORMAT,
  PRODUCE_QUERY,
  seriesHref,
  type ProduceFormat,
} from '@/lib/clips/routes';
import { classifyFullDemoLoadFailure, fullDemoEmptyState, type FullDemoLoadFailure } from '@/lib/full-demo';
import { FULL_DEMO_CAPTURE_VARIANT } from '@/lib/full-demo-plan';
import {
  MATCH_PLAYS_ANALYZING_DESCRIPTION,
  MATCH_PLAYS_ANALYZING_TITLE,
  matchPlaysEmptySentence,
} from '@/lib/match-plays-empty';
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
import { CREATE_FLOW } from '@/lib/produce/create-flow';
import {
  LONG_VIDEO_KIND,
  longVideoKind,
  longVideoKindHref,
  longVideoKinds,
  parseHorizontalParam,
  type LongVideoKind,
} from '@/lib/produce/long-video-kind';
import { isSeriesId } from '@/lib/series-status';
import { prettyMapName } from '@/lib/format';
import { MapCover } from '@/components/brand/map-cover';
import { STUDIO_POLL_INTERVALS } from '@/lib/studio-query/activity';
import { studioQueryKeys } from '@/lib/studio-query/query-keys';
import { useClips, useDeathClips } from '@/lib/studio-query/use-demos';
import { useHorizontalDraft } from '@/hooks/use-horizontal-draft';
import { useShortEditSeed } from '@/hooks/use-short-edit-seed';
import { useStudioActivity } from '@/components/providers/studio-activity-provider';
import { Badge } from '@/components/ds/badge';
import { Button } from '@/components/ds/button';
import { CreationLayout } from '@/components/ds/creation-layout';
import { EmptyState } from '@/components/ds/empty-state';
import { ProgressBar } from '@/components/ds/progress-bar';
import { StageMonitor } from '@/components/ds/stage-monitor';
import { Surface } from '@/components/ds/surface';
import { WorkspaceSplitLayout } from '@/components/ds/workspace-split-layout';
import { CinematicPlanner } from '@/components/produce/cinematic-planner';
import { FullPovProducer } from '@/components/produce/full-pov-producer';
import { CapturePreflightBanner } from '@/components/produce/capture-preflight-banner';
import { LongVideoKindSwitch } from '@/components/produce/long-video-kind-switch';
import { ShortProducer } from '@/components/produce/short-producer';
import { useProduceBack } from '@/components/produce/use-produce-back';
import { WorkspaceStepper, type StepPicture } from '@/components/produce/workspace-stepper';
import { playerInitial } from '@/lib/api/faceit-avatar';

const FAST_POLL_MS = 1500;
const CAPTURE_POLL_MS = 4000;
const DIAGNOSTICS_SETTINGS_HREF = '/settings#telemetry-settings-title';


export type ProducePageQuery = Record<string, string | string[] | undefined>;

export function ProducePage({
  id,
  format,
  query,
  cinematicPreview = false,
}: {
  id: string;
  format: ProduceFormat;
  query: ProducePageQuery;
  cinematicPreview?: boolean;
}): ReactNode {
  const series = query[PRODUCE_QUERY.series];
  const seriesId = typeof series === 'string' && isSeriesId(series) ? series : null;
  const focusRounds = parseRoundsParam(query[PRODUCE_QUERY.rounds]);
  const videoEdit = parseVideoEditParam(query);
  const shortEdit = useShortEditSeed(id, videoEdit?.variant === FULL_DEMO_CAPTURE_VARIANT ? null : videoEdit);
  const horizontal = useHorizontalDraft(
    id,
    format === PRODUCE_FORMAT.full && videoEdit === null ? parseHorizontalParam(query) : null,
  );
  const router = useRouter();
  const activity = useStudioActivity();
  const recBusy = activity.jobs.some((job) => job.stage === 'recording');
  const { back, stepTargets } = useProduceBack({ jobId: id, format, seriesId });
  const deathsLoadedRef = useRef(false);
  const deathsSettledRef = useRef(false);
  const [deathPlays, setDeathPlays] = useState<Play[]>([]);
  const [chosenKind, setChosenKind] = useState<LongVideoKind | null>(null);
  const [shortPlanJobId, setShortPlanJobId] = useState<string | null>(null);

  useEffect(() => {
    deathsLoadedRef.current = false;
    deathsSettledRef.current = false;
    setDeathPlays([]);
  }, [id, format]);

  const matchQuery = useQuery<Match | null>({
    queryKey: studioQueryKeys.demos.detail(id),
    queryFn: () => api.getMatch(id),
    refetchInterval: (q) => {
      if (!activity.windowActive) return false;
      const m = q.state.data;
      if (m && matchRowStage(m.status) === HUB_ROW_STAGE.parsing) {
        if (activity.sseConnected) return STUDIO_POLL_INTERVALS.sseFallbackMs;
        return activity.captureActive ? CAPTURE_POLL_MS : FAST_POLL_MS;
      }
      return false;
    },
  });

  const match = matchQuery.data ?? null;
  const matchReady = match !== null && matchRowStage(match.status) === HUB_ROW_STAGE.ready;
  const povCount = match?.povPlayers?.length ?? 0;

  const clipsQuery = useClips(id, { enabled: matchReady });
  const recapQuery = useQuery<Play[]>({
    queryKey: studioQueryKeys.demos.recapClips(id),
    queryFn: () => api.findRecapClips(id),
    enabled: matchReady,
    refetchInterval: (q) => {
      if (!activity.windowActive) return false;
      if (format !== PRODUCE_FORMAT.full || povCount >= 2) return false;
      const rounds = q.state.data;
      if (rounds !== undefined && rounds.length === 0) {
        if (activity.sseConnected) return STUDIO_POLL_INTERVALS.sseFallbackMs;
        return activity.captureActive ? CAPTURE_POLL_MS : FAST_POLL_MS;
      }
      return false;
    },
  });
  const deathClipsQuery = useDeathClips(id, {
    enabled: matchReady && format === PRODUCE_FORMAT.short && !deathsLoadedRef.current,
  });

  const plays = matchReady ? (clipsQuery.data ?? []) : [];
  const rounds = matchReady ? (recapQuery.data ?? []) : [];

  useEffect(() => {
    if (!matchReady) {
      deathsLoadedRef.current = false;
      deathsSettledRef.current = false;
      setDeathPlays([]);
      return;
    }
    const nextDeaths = deathClipsQuery.data;
    if (nextDeaths && nextDeaths.length > 0) {
      setDeathPlays(nextDeaths);
      deathsLoadedRef.current = true;
    }
    if (!deathClipsQuery.isPending) deathsSettledRef.current = true;
  }, [matchReady, format, deathClipsQuery.data, deathClipsQuery.isPending]);

  useEffect(() => {
    if (matchReady && (plays.length > 0 || deathsLoadedRef.current)) {
      setShortPlanJobId(id);
    }
  }, [id, matchReady, plays.length, deathPlays.length]);

  const loaded =
    !matchQuery.isPending &&
    (!matchReady ||
      (!clipsQuery.isPending &&
        !recapQuery.isPending &&
        (format !== PRODUCE_FORMAT.short || deathsSettledRef.current ||
          (!deathClipsQuery.isPending && !deathClipsQuery.data?.length))));

  if (!loaded) return <ProduceLoading format={format} seriesId={seriesId} />;

  const backHref = seriesId ? seriesHref(seriesId, format) : flowHref(format);
  const backLabel = seriesId ? 'Serie' : FLOW_TITLE[format];
  const flowName = format === PRODUCE_FORMAT.full ? CREATE_FLOW.full : CREATE_FLOW.short;

  const loadFailure: FullDemoLoadFailure =
    match === null && matchQuery.isError ? classifyFullDemoLoadFailure(matchQuery.error) : null;
  const pollError: FullDemoLoadFailure =
    match !== null && matchQuery.isError ? classifyFullDemoLoadFailure(matchQuery.error) : null;

  if (!match) {
    const empty = matchEmptyState(loadFailure);
    const Icon = empty.icon;
    return (
      <WorkspaceSplitLayout
        stepper={<WorkspaceStepper flow={flowName} step={1} backHref={backHref} backLabel={backLabel} />}
        stage={
          <EmptyState
            icon={<Icon />}
            title={empty.title}
            description={empty.description}
            action={<ExitButton href={backHref}>{backLabel}</ExitButton>}
          />
        }
        inspector={
          <div className="flex flex-col gap-2">
            <h1 className="text-[18px] font-semibold text-(--sp-ink-1)">{empty.title}</h1>
            <p className="text-xs leading-relaxed text-(--sp-ink-2)">{empty.description}</p>
          </div>
        }
      />
    );
  }

  const stage = matchRowStage(match.status);
  const multiPov = povCount > 1;
  const offered = longVideoKinds(povCount, cinematicPreview);
  const kind = longVideoKind(offered, query[PRODUCE_QUERY.video]);
  const kinds = format === PRODUCE_FORMAT.full && stage === HUB_ROW_STAGE.ready ? offered : [];
  const chooseKind = (next: typeof kind): void => {
    setChosenKind(null);
    const current = Object.fromEntries(new URLSearchParams(window.location.search));
    router.replace(longVideoKindHref({ jobId: id, kind: next, query: current }), { scroll: false });
  };
  const chooseKindInPanel = (next: typeof kind): void => {
    chooseKind(next);
    setChosenKind(next);
  };
  const videoKind =
    kinds.length > 1 ? { kinds, value: kind, justChosen: chosenKind === kind, onChange: chooseKindInPanel } : undefined;

  const producible = stage !== HUB_ROW_STAGE.failed;
  const stepper = producible ? (
    <WorkspaceStepper
      flow={flowName}
      step={workflowStep(stage)}
      pictures={[{ art: <MapCover map={match.map} />, label: prettyMapName(match.map) }, playerStepPicture(match)]}
      targets={stepTargets}
      backHref={backHref}
      backLabel={backLabel}
      rightSlot={
        <div className="flex flex-wrap items-center gap-2">
          {kinds.length > 1 && kind === LONG_VIDEO_KIND.cinematic ? (
            <LongVideoKindSwitch kinds={kinds} value={kind} onChange={chooseKind} />
          ) : null}
          <Badge tone="neutral" mono size="sm">
            {format === PRODUCE_FORMAT.full ? '16:9' : '9:16'}
          </Badge>
        </div>
      }
    />
  ) : (
    <WorkspaceStepper flow={flowName} step={1} backHref={backHref} backLabel={backLabel} />
  );

  const pollBanner =
    pollError !== null ? (
      <Surface
        level="z2"
        radius="control"
        role="alert"
        className="flex items-center gap-2.5 border-(--sp-warning)/45 bg-(--sp-warning)/10 px-3.5 py-2.5 text-xs text-(--sp-warning)"
      >
        <AlertTriangle className="size-4 shrink-0" aria-hidden />
        <span>{pollError === 'offline' ? PRODUCE_POLL_OFFLINE : PRODUCE_POLL_ERROR}</span>
      </Surface>
    ) : null;

  const preflightBanner = <CapturePreflightBanner jobId={id} />;

  if (stage === HUB_ROW_STAGE.ready && format === PRODUCE_FORMAT.full && kind === LONG_VIDEO_KIND.match && videoKind) {
    return (
      <FullPovProducer
        active
        matchId={id}
        match={match}
        rounds={rounds}
        recBusy={recBusy}
        seriesId={seriesId}
        videoKind={videoKind}
        selectedRounds={focusRounds}
        edit={videoEdit?.variant === FULL_DEMO_CAPTURE_VARIANT ? videoEdit : null}
        stepper={stepper}
        topBanner={
          <>
            {pollBanner}
            {preflightBanner}
          </>
        }
      />
    );
  }

  if (stage === HUB_ROW_STAGE.ready && format === PRODUCE_FORMAT.full && kind === LONG_VIDEO_KIND.cinematic) {
    return <CinematicPlanner key={id} jobId={id} stepper={stepper} topBanner={pollBanner} />;
  }

  if (stage === HUB_ROW_STAGE.ready) {
    const shortUnavailable = plays.length === 0 && deathPlays.length === 0;
    const onePlayerSummary = format === PRODUCE_FORMAT.full && !multiPov;

    if (shortUnavailable && onePlayerSummary) {
      return (
        <WorkspaceSplitLayout
          stepper={stepper}
          stage={
            <EmptyState
              icon={<SearchX />}
              title={PRODUCE_SUMMARY_NO_KILLS.title}
              description={PRODUCE_SUMMARY_NO_KILLS.description}
              action={
                <Button type="button" variant="primary" onClick={() => chooseKind(LONG_VIDEO_KIND.match)}>
                  {LONG_VIDEO_KIND_LABEL.partida}
                </Button>
              }
              secondaryAction={
                <ExitButton href={backHref} variant="secondary">
                  {backLabel}
                </ExitButton>
              }
            />
          }
          inspector={
            <div className="flex flex-col gap-2">
              <h1 className="text-[18px] font-semibold text-(--sp-ink-1)">{PRODUCE_SUMMARY_NO_KILLS.title}</h1>
              <p className="text-xs leading-relaxed text-(--sp-ink-2)">{PRODUCE_SUMMARY_NO_KILLS.description}</p>
            </div>
          }
        />
      );
    }

    if (shortUnavailable && clipsQuery.isError) {
      return (
        <CreationLayout stepper={stepper} banner={pollBanner}>
          <Surface level="z2" radius="card" role="alert" className="flex flex-col items-start gap-4 px-5 py-6">
            <h1 className="text-[20px] leading-tight font-semibold text-(--sp-ink-1)">No se pudieron cargar las jugadas.</h1>
            <Button type="button" variant="primary" size="lg" loading={clipsQuery.isFetching} onClick={() => void clipsQuery.refetch()}>
              Reintentar
            </Button>
          </Surface>
        </CreationLayout>
      );
    }

    if (shortUnavailable) {
      const names = multiPov ? (match.povPlayers ?? []).map((player) => player.name) : [match.player ?? ''];
      return (
        <CreationLayout stepper={stepper} banner={pollBanner}>
          <Surface level="z2" radius="card" className="flex flex-col items-start gap-4 px-5 py-6">
            <h1 className="text-[20px] leading-tight font-semibold wrap-anywhere text-(--sp-ink-1)">
              {matchPlaysEmptySentence(names)}
            </h1>
            {'onSelect' in back ? (
              <Button type="button" variant="primary" size="lg" loading={back.busy === true} onClick={back.onSelect}>
                Elegir otro jugador
              </Button>
            ) : (
              <ExitButton href={back.href}>{back.label}</ExitButton>
            )}
          </Surface>
        </CreationLayout>
      );
    }

    const warningBanner = (
      <>
        {pollBanner}
        {preflightBanner}
        {shortEdit.status === 'failed' ? (
          <p role="alert" className="text-xs text-(--sp-warning)">
            No se pudo abrir esa versión del vídeo: el productor empieza con la selección habitual.
          </p>
        ) : null}
        {horizontal.status === 'failed' ? (
          <p role="alert" className="text-xs text-(--sp-warning)">
            No se pudo preparar el horizontal de ese Short: el productor empieza con la selección habitual.
          </p>
        ) : null}
      </>
    );

    if (shortPlanJobId === id && shortEdit.status !== 'loading' && horizontal.status !== 'loading') {
      return (
        <ShortProducer
          key={id}
          matchId={id}
          match={match}
          plays={plays}
          deathPlays={deathPlays}
          seriesId={seriesId}
          focusRounds={focusRounds}
          editSeed={shortEdit.seed}
          horizontal={horizontal.draft}
          videoKind={videoKind}
          format={format === PRODUCE_FORMAT.full ? 'landscape-16x9' : 'short-9x16'}
          stepper={stepper}
          topBanner={warningBanner}
        />
      );
    }

    return <ProduceLoading format={format} seriesId={seriesId} />;
  }

  let emptyNode: ReactNode = null;
  if (stage === HUB_ROW_STAGE.unpicked) {
    emptyNode = (
      <EmptyState
        icon={<Users />}
        title={PRODUCE_MATCH_NO_POV.title}
        description={PRODUCE_MATCH_NO_POV.description}
        action={
          <Button type="button" variant="primary" onClick={() => router.push(flowHref(format, { job: id }))}>
            {PRODUCE_PICK_POV_CTA}
          </Button>
        }
        secondaryAction={
          <ExitButton href={backHref} variant="secondary">
            {backLabel}
          </ExitButton>
        }
      />
    );
  } else if (stage === HUB_ROW_STAGE.failed) {
    emptyNode = (
      <EmptyState
        icon={<AlertTriangle />}
        title={jobFailureTitle(match.failureReason)}
        description={parseFailureReason(match.failureReason, { job: true }).message}
        action={
          <ExitButton href={backHref} variant="secondary">
            {backLabel}
          </ExitButton>
        }
        secondaryAction={
          <Button type="button" variant="secondary" onClick={() => router.push(DIAGNOSTICS_SETTINGS_HREF)}>
            Abrir Ajustes
          </Button>
        }
      />
    );
  } else if (stage === HUB_ROW_STAGE.parsing) {
    emptyNode = (
      <StageMonitor
        aspect={format === PRODUCE_FORMAT.full ? '16:9' : '9:16'}
        title={MATCH_PLAYS_ANALYZING_TITLE}
        subtitle={match.player ? `Analizando jugadas de ${match.player}` : undefined}
      >
        <div className="flex size-full flex-col items-center justify-center gap-4 px-6 text-center">
          <span className="grid size-12 place-items-center rounded-[var(--sp-radius-card)] border border-(--sp-hairline-strong) bg-(--sp-surface-elevated)">
            <Loader2 aria-hidden className="size-5 animate-spin text-(--sp-brand-pulse)" />
          </span>
          <p className="max-w-sm text-xs leading-relaxed text-(--sp-ink-2)">{MATCH_PLAYS_ANALYZING_DESCRIPTION}</p>
          <div className="w-full max-w-64">
            <ProgressBar indeterminate tone="brand" size="sm" label={MATCH_PLAYS_ANALYZING_TITLE} />
          </div>
        </div>
      </StageMonitor>
    );
  }

  return (
    <WorkspaceSplitLayout
      stepper={stepper}
      stage={
        <div className="flex flex-col gap-4">
          {pollBanner}
          {emptyNode}
        </div>
      }
      inspector={
        <div className="flex flex-col gap-2">
          <h1 className="text-[18px] font-semibold text-(--sp-ink-1)">{FLOW_TITLE[format]}</h1>
          <p className="text-xs text-(--sp-ink-2)">
            {stage === HUB_ROW_STAGE.parsing
              ? 'El panel de preparación se abrirá en cuanto termine el análisis.'
              : 'Revisa el estado de la demo para continuar.'}
          </p>
        </div>
      }
      inspectorFooter={
        <ExitButton href={backHref} variant="secondary">
          {backLabel}
        </ExitButton>
      }
    />
  );
}

function ExitButton({
  href,
  variant = 'primary',
  children,
}: {
  href: string;
  variant?: 'primary' | 'secondary';
  children: ReactNode;
}): ReactNode {
  return (
    <Button variant={variant} asChild>
      <Link href={href}>
        <ChevronLeft aria-hidden />
        {children}
      </Link>
    </Button>
  );
}

function playerStepPicture(match: Match): StepPicture | null {
  const names = match.povPlayers?.map((p) => p.name) ?? (match.player ? [match.player] : []);
  if (names.length === 0) return null;
  return {
    kind: 'player',
    art: <span className="text-[11px] font-semibold text-(--sp-ink-1)">{names.length > 1 ? names.length : playerInitial(names[0])}</span>,
    label: match.player ?? names[0],
  };
}

function workflowStep(stage: HubRowStage): number {
  if (stage === HUB_ROW_STAGE.unpicked) return 1;
  return 2;
}

function matchEmptyState(failure: FullDemoLoadFailure): { icon: typeof SearchX; title: string; description: string } {
  if (failure === 'offline') return { icon: Unplug, ...fullDemoEmptyState(failure) };
  if (failure === 'error') return { icon: AlertTriangle, ...fullDemoEmptyState(failure) };
  return { icon: SearchX, ...PRODUCE_MATCH_MISSING };
}

export function ProduceLoading({ format, seriesId }: { format: ProduceFormat; seriesId: string | null }): ReactNode {
  const flowName = format === PRODUCE_FORMAT.full ? CREATE_FLOW.full : CREATE_FLOW.short;
  const backHref = seriesId ? seriesHref(seriesId, format) : flowHref(format);
  const backLabel = seriesId ? 'Serie' : FLOW_TITLE[format];
  const stepper = <WorkspaceStepper flow={flowName} step={2} backHref={backHref} backLabel={backLabel} />;
  return (
    <CreationLayout
      stepper={stepper}
      stageShape={format === PRODUCE_FORMAT.full ? 'landscape' : 'portrait'}
      stage={<div className="h-[60dvh] animate-pulse rounded-[var(--sp-radius-card)] bg-(--sp-surface-card)" />}
    >
      <div className="flex flex-col gap-4" role="status" aria-label="Cargando la partida">
        <div className="h-40 animate-pulse rounded-[var(--sp-radius-card)] bg-(--sp-surface-card)" />
        <div className="h-56 animate-pulse rounded-[var(--sp-radius-card)] bg-(--sp-surface-card)" />
      </div>
    </CreationLayout>
  );
}
