'use client';

import { draftVersion, writeDraft } from '@/lib/studio-query/drafts';
import { useSearchParams } from 'next/navigation';
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { toast } from 'sonner';
import { parseFailureReason } from '@/lib/api/failure-reason';
import type { Match, Play } from '@/lib/api/types';
import { checkFullDemoCapture, fetchStorageSpace, listVideoVersions, projectCaptureCheck } from '@/lib/api/video-edit';
import { PRODUCE_FORMAT, RESULTS_HREF, STORAGE_HREF, seriesHref, type VideoEdit, withoutRoundsParam } from '@/lib/clips/routes';
import {
  approveFullDemo,
  currentFullDemoOptions,
  fullDemoApprovalKey,
  fullDemoOptionsKey,
  fullDemoTimingKey,
  fullDemoPlanEdit,
  isFullDemoOptions,
  loadFullDemoCameraCandidates,
  loadFullDemoPlan,
  loadFullDemoPlanVersion,
  saveFullDemoPlan,
  withFullDemoRoundTitles,
  withFullDemoRounds,
  FULL_DEMO_CAPTURE_VARIANT,
  type FullDemoBumperOptions,
  type FullDemoCameraCandidates,
  type FullDemoDocument,
  type FullDemoOptions,
  type FullDemoProPlayer,
} from '@/lib/full-demo-plan';
import {
  captureNote,
  editCtaLabel,
  pickVersion,
  recapSeconds,
  spaceWarning,
  versionDateLabel,
  type CaptureCheck,
  type SpaceCheck,
} from '@/lib/produce/edit-capture';
import { FULL_DEMO_VOICE_LABEL, fullDemoBriefItems } from '@/lib/produce/full-demo-brief';
import { effectiveCameraSelection, visibleCameraCandidates } from '@/lib/produce/full-demo-camera';
import { fullDemoSubtitles } from '@/lib/produce/subtitles';
import { FULL_DEMO_ERROR_CODES } from '@/lib/produce/full-demo-notices';
import { humanErrorText } from '@/lib/human-error';
import {
  availableFullDemoBumpers,
  recallFullDemoBumpers,
  rememberFullDemoBumpers,
  withRememberedBumpers,
} from '@/lib/produce/full-demo-bumper-memory';
import { fullDemoQueueToast } from '@/lib/produce/full-demo-queue-toast';
import { FULL_DEMO_MISSING_FILES, hasMissingFullDemoFiles } from '@/lib/produce/full-demo-requirements';
import {
  PRODUCE_DRAFT_RESET,
  PRODUCE_FULL_CTA,
  PRODUCE_FULL_DRAFT_RESTORED,
  PRODUCE_FULL_TITLE,
} from '@/lib/produce/copy';
import { approximateMinutes, estimateRoundWork, formatVideoDuration, fullDemoDurationSeconds, fullDemoOrderRounds } from '@/lib/produce/full-demo-order';
import { prettyMapName } from '@/lib/format';
import { consumeReviewRoundTitles } from '@/lib/library/analysis-video';
import { formatBytes } from '@/lib/storage';
import { getBrandKit } from '@/lib/brand-kit';
import { getChannelStyle } from '@/lib/channel-style';
import { isCustomHudTheme } from '@/lib/custom-hud';
import { currentEdition } from '@/lib/edition-routes';
import { listHudThemes } from '@/lib/hud-themes';
import { applyChannelStyleToFullDemo } from '@/lib/produce/channel-style';
import { useFullDemoChannelStyle } from '@/hooks/use-full-demo-channel-style';
import { useFullDemoHudChoice } from '@/hooks/use-full-demo-hud-choice';
import { useOptionsPanel } from '@/hooks/use-options-panel';
import { useCreateVideoMutation } from '@/lib/studio-query/use-videos';
import { cn } from '@/lib/utils';
import { Button, DS_FOCUS_RING } from '@/components/ds/button';
import { CreationLayout } from '@/components/ds/creation-layout';
import { OptionsPanelButton } from '@/components/ds/options-panel';
import { FullDemoHudPreview } from './full-demo-hud';
import { FullDemoHudThumbnails } from './full-demo-hud-thumbnails';
import { FullDemoOptionsPanel, type FullDemoOptionId } from './full-demo-options-panel';
import { FullDemoActionBar, FullDemoSummary } from './full-demo-summary';
import type { VideoKindChoice } from './video-kind-option';
import { useProduceBack } from './use-produce-back';
import { useJobSubtitles } from './use-job-subtitles';
import { CaptureGateSlot, useCaptureGate } from './capture-gate-slot';

const CAPTURE_CHECK_DELAY_MS = 1200;
const LINK_CLASS = cn(
  'text-(--sp-ink-1) underline decoration-(--sp-hairline-strong) underline-offset-4 hover:decoration-(--sp-ink-1)',
  DS_FOCUS_RING,
);

export type FullPovProducerProps = {
  active: boolean;
  matchId: string;
  match: Match;
  rounds: Play[];
  recBusy: boolean;
  seriesId: string | null;
  selectedRounds?: readonly number[] | null;
  edit?: VideoEdit | null;
  videoKind: VideoKindChoice;
  stepper?: ReactNode;
  topBanner?: ReactNode;
};

export function FullPovProducer({
  active,
  matchId,
  match,
  rounds: recap,
  recBusy,
  seriesId,
  selectedRounds = null,
  edit = null,
  videoKind,
  stepper,
  topBanner,
}: FullPovProducerProps): ReactNode {
  const router = useRouter();
  const createVideoMutation = useCreateVideoMutation();
  const { back } = useProduceBack({ jobId: matchId, format: PRODUCE_FORMAT.full, seriesId });
  const doneHref = seriesId ? seriesHref(seriesId, PRODUCE_FORMAT.full) : RESULTS_HREF;
  const [document, setDocument] = useState<FullDemoDocument | null>(null);
  const [options, setOptions] = useState<FullDemoOptions | null>(null);
  const [radarAvailable, setRadarAvailable] = useState(false);
  const [proPlayers, setProPlayers] = useState<readonly FullDemoProPlayer[]>([]);
  const [baseline, setBaseline] = useState<FullDemoOptions | null>(null);
  const [restored, setRestored] = useState(false);
  const [showMissing, setShowMissing] = useState(false);
  const [busy, setBusy] = useState<'load' | 'create' | 'asset' | null>('load');
  const [error, setError] = useState<string | null>(null);
  const [loadAttempt, setLoadAttempt] = useState(0);
  const [cameraCandidates, setCameraCandidates] = useState<FullDemoCameraCandidates | null>(null);
  const [cameraLoading, setCameraLoading] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [cameraRetry, setCameraRetry] = useState(0);
  const [libraryMatchId, setLibraryMatchId] = useState<string | null>(null);
  const createRequest = useRef<AbortController | null>(null);
  const [captureState, setCaptureState] = useState<{ key: string | null; check: CaptureCheck | null }>({
    key: null,
    check: null,
  });
  const [editedDate, setEditedDate] = useState<string | null>(null);
  const [libraryVoices, setLibraryVoices] = useState<string | null>(null);
  const editVariant = edit?.variant ?? null;
  const editRevision = edit?.revision ?? null;
  const draftKey = 'cliphub.full-demo.draft.v1:' + draftVersion(matchId, useSearchParams().get('copia'));
  const [draftSaved, setDraftSaved] = useState<boolean | null>(null);
  function persist(options: FullDemoOptions): void {
    try {
      writeDraft(localStorage, { key: draftKey, data: { fullOptions: options } });
      setDraftSaved(true);
    } catch {
      setDraftSaved(false);
    }
  }
  const roundsKey = selectedRounds?.join(',') ?? '';
  const channelStyle = useFullDemoChannelStyle({ options, radarAvailable, onChange: change });
  const hud = useFullDemoHudChoice({ options, radarAvailable, onChange: change });
  const panel = useOptionsPanel<FullDemoOptionId>(videoKind.justChosen ? 'kind' : null);
  const uploads = useRef<AbortController | null>(null);
  const uploadSignal = useCallback((): AbortSignal => {
    uploads.current ??= new AbortController();
    return uploads.current.signal;
  }, []);
  useEffect(
    () => () => {
      uploads.current?.abort();
      uploads.current = null;
    },
    [],
  );
  const subtitles = useJobSubtitles({
    jobId: matchId,
    voices: options?.audio.voice.enabled === true,
    voicesLabel: FULL_DEMO_VOICE_LABEL,
    enabled: options !== null && fullDemoSubtitles(options).enabled,
    planAvailability: document?.voice.availability ?? null,
    onAvailability: setLibraryVoices,
  });

  useEffect(() => {
    const controller = new AbortController();
    setBusy('load');
    setError(null);
    setDocument(null);
    setOptions(null);
    setBaseline(null);
    setRestored(false);
    setShowMissing(false);
    setCaptureState({ key: null, check: null });
    setEditedDate(null);
    setCameraCandidates(null);
    setCameraLoading(false);
    setCameraError(null);
    setLibraryMatchId(null);

    const loadPlan = async (signal: AbortSignal) => {
      if (editVariant === null) return { loaded: await loadFullDemoPlan(matchId, signal), version: null };
      const version = pickVersion(await listVideoVersions({ jobId: matchId, variant: editVariant, signal }), editRevision);
      const loaded = version?.planId
        ? await loadFullDemoPlanVersion({ jobId: matchId, planId: version.planId, signal })
        : await loadFullDemoPlan(matchId, signal);
      return { loaded, version };
    };

    void loadPlan(controller.signal)
      .then(async ({ loaded, version }) => {
        if (controller.signal.aborted) return;
        let remembered: FullDemoBumperOptions | undefined;
        if (!loaded.document) {
          const recalled = recallFullDemoBumpers();
          remembered = await availableFullDemoBumpers(recalled, controller.signal);
          if (controller.signal.aborted) return;
          if (recalled && JSON.stringify(remembered) !== JSON.stringify(recalled)) rememberFullDemoBumpers(remembered);
        }
        const focus = roundsKey === '' ? null : roundsKey.split(',').map(Number);
        let saved = currentFullDemoOptions(loaded.document?.options ?? withRememberedBumpers(loaded.defaults, remembered));
        if (!loaded.document && editVariant === null && currentEdition() === 'desktop') {
          const savedStyle = await getChannelStyle(controller.signal).catch(() => null);
          if (controller.signal.aborted) return;
          if (savedStyle?.full_demo) {
            const hudId = savedStyle.full_demo.hud_theme_id;
            const needsThemes = Boolean(hudId && hudId !== 'native' && !isCustomHudTheme(hudId));
            const [themes, kit] = await Promise.all([
              needsThemes ? listHudThemes(controller.signal).then((res) => res.themes).catch(() => []) : Promise.resolve([]),
              getBrandKit(controller.signal).catch(() => null),
            ]);
            if (controller.signal.aborted) return;
            saved = applyChannelStyleToFullDemo({
              options: saved,
              radarAvailable: loaded.radar_available === true,
              style: savedStyle,
              customThemes: themes,
              brandKit: kit,
            });
          }
        }
        const base = focus ? withFullDemoRounds(saved, focus) : saved;
        let draft: unknown = null;
        if (editVariant === null) {
          try {
            const raw = localStorage.getItem(draftKey);
            draft = raw ? JSON.parse(raw) : null;
            if (draft && typeof draft === 'object') {
              if ('fullOptions' in draft) draft = draft.fullOptions;
              else {
                Reflect.deleteProperty(draft, 'draftName');
                Reflect.deleteProperty(draft, 'savedAt');
              }
            }
          } catch {}
        }
        const drafted = isFullDemoOptions(draft) ? currentFullDemoOptions(draft) : base;
        const roundTargeted = focus ? withFullDemoRounds(drafted, focus) : drafted;
        const pendingTitles = editVariant === null ? consumeReviewRoundTitles(matchId) : [];
        const initial = pendingTitles.length > 0 ? withFullDemoRoundTitles(roundTargeted, pendingTitles) : roundTargeted;
        setRestored(fullDemoOptionsKey(initial) !== fullDemoOptionsKey(base));
        const loadedCapture = projectCaptureCheck(loaded.capture);
        setCaptureState({
          key: loadedCapture && loaded.document ? fullDemoOptionsKey(currentFullDemoOptions(loaded.document.options)) : null,
          check: loadedCapture,
        });
        setEditedDate(version ? versionDateLabel(version.createdAt) : null);
        setCameraCandidates(loaded.second_camera_candidates ?? null);
        setLibraryMatchId(loaded.library_match_id ?? null);
        setDocument(loaded.document);
        setBaseline(base);
        setOptions(initial);
        setRadarAvailable(loaded.radar_available === true);
        setProPlayers(loaded.pro_players ?? []);
        setBusy(null);
      })
      .catch((failure: unknown) => {
        if (controller.signal.aborted) return;
        setError(
          humanErrorText({ error: failure, lead: 'No se pudo cargar la preparación de la demo completa.', codes: FULL_DEMO_ERROR_CODES }),
        );
        setBusy(null);
      });
    return () => controller.abort();
  }, [matchId, draftKey, loadAttempt, roundsKey, editVariant, editRevision]);

  const optionsKey = options === null ? null : fullDemoOptionsKey(options);
  const checkedKey = captureState.key;
  useEffect(() => {
    if (
      editVariant === null ||
      options === null ||
      optionsKey === null ||
      optionsKey === checkedKey ||
      !isFullDemoOptions(options)
    ) {
      return;
    }
    const controller = new AbortController();
    const timer = setTimeout(() => {
      void checkFullDemoCapture({ jobId: matchId, options, signal: controller.signal })
        .catch(() => null)
        .then((check) => {
          if (!controller.signal.aborted) setCaptureState({ key: optionsKey, check });
        });
    }, CAPTURE_CHECK_DELAY_MS);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [matchId, editVariant, options, optionsKey, checkedKey]);

  const capture = checkedKey === optionsKey ? captureState.check : null;
  const visibleCameraChoices =
    cameraCandidates?.status === 'ready' ? visibleCameraCandidates(cameraCandidates.candidates, options?.rounds) : [];
  const selectedCameraCount = options ? effectiveCameraSelection(visibleCameraChoices, options.second_camera).size : 0;
  const plannedDuration = document && options && fullDemoTimingKey(document.options) === fullDemoTimingKey(options)
    ? fullDemoDurationSeconds(document) : null;
  const sourceSeconds = plannedDuration && document
    ? document.rounds.reduce((sum, round) => sum + round.capture_end_tick - round.capture_start_tick, 0) / document.clock.tick_rate
    : recapSeconds(recap, options?.rounds ?? []);
  const estimate = capture?.estimate ?? (options ? estimateRoundWork({ roundSeconds: sourceSeconds, cameraCount: selectedCameraCount, plannedDuration }) : null);
  const [newSpace, setNewSpace] = useState<{ key: string; space: SpaceCheck | null } | null>(null);
  const renderSeconds = capture?.space ? 0 : (estimate?.duration_seconds ?? 0);
  const captureSeconds = estimate?.capture_seconds ?? 0;
  const workKey = `${matchId}/${captureSeconds}/${renderSeconds}`;
  useEffect(() => {
    if (renderSeconds === 0) return;
    const controller = new AbortController();
    const timer = setTimeout(() => {
      void fetchStorageSpace({ captureSeconds, renderSeconds, signal: controller.signal })
        .catch(() => null)
        .then((space) => {
          if (!controller.signal.aborted) setNewSpace({ key: workKey, space });
        });
    }, CAPTURE_CHECK_DELAY_MS);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [captureSeconds, renderSeconds, workKey]);

  const cameraEnabled = options?.second_camera?.enabled === true;
  const cameraNeedsScan = cameraCandidates?.status === 'needs_scan';
  useEffect(() => {
    if (!cameraEnabled || !cameraNeedsScan) return;
    const controller = new AbortController();
    setCameraLoading(true);
    setCameraError(null);
    void loadFullDemoCameraCandidates(matchId, controller.signal)
      .then((next) => {
        if (controller.signal.aborted) return;
        setCameraCandidates(next ?? { status: 'unavailable', candidates: [] });
        setCameraLoading(false);
      })
      .catch((failure: unknown) => {
        if (controller.signal.aborted) return;
        setCameraError(
          humanErrorText({ error: failure, lead: 'No se pudieron buscar los momentos de la partida.', codes: FULL_DEMO_ERROR_CODES }),
        );
        setCameraLoading(false);
      });
    return () => {
      controller.abort();
      setCameraLoading(false);
    };
  }, [matchId, cameraEnabled, cameraNeedsScan, cameraRetry]);

  useEffect(
    () => () => {
      const request = createRequest.current;
      if (request) {
        createRequest.current = null;
        request.abort();
      }
    },
    [matchId],
  );

  useEffect(() => {
    if (!active) {
      const request = createRequest.current;
      if (request) {
        createRequest.current = null;
        request.abort();
        setBusy((current) => (current === 'create' ? null : current));
      }
    }
  }, [active]);

  function change(next: FullDemoOptions): void {
    next = currentFullDemoOptions(next);
    if (JSON.stringify(next.bumpers ?? null) !== JSON.stringify(options?.bumpers ?? null)) {
      rememberFullDemoBumpers(next.bumpers);
    }
    if (options && JSON.stringify(next.rounds ?? null) !== JSON.stringify(options.rounds ?? null)) {
      const href = withoutRoundsParam(window.location.href);
      if (href !== null) window.history.replaceState(null, '', href);
    }
    setOptions(next);
    persist(next);
  }

  function startOver(): void {
    if (!baseline || busy) return;
    try {
      localStorage.removeItem(draftKey);
      setDraftSaved(null);
    } catch {}
    setOptions(baseline);
    setRestored(false);
    setShowMissing(false);
    setError(null);
  }

  const ready = options !== null && busy === null && isFullDemoOptions(options);
  const missingFiles = options !== null && hasMissingFullDemoFiles(options);
  const dirty = options !== null && (document === null || fullDemoOptionsKey(document.options) !== fullDemoOptionsKey(options));

  async function saveCurrentPlan(signal?: AbortSignal): Promise<FullDemoDocument> {
    if (!options) throw new Error('No se pudo preparar el plan.');
    const planned = await saveFullDemoPlan(matchId, options, signal);
    if (signal?.aborted) throw new DOMException('La preparación se canceló.', 'AbortError');
    setDocument(planned);
    setOptions(planned.options);
    persist(planned.options);
    return planned;
  }

  async function create(): Promise<void> {
    if (!options || busy) return;
    if (hasMissingFullDemoFiles(options)) {
      setShowMissing(true);
      panel.show('bumpers');
      return;
    }
    const controller = new AbortController();
    createRequest.current = controller;
    setBusy('create');
    setError(null);
    try {
      const planned =
        editVariant === null && document && fullDemoApprovalKey(document, options)
          ? document
          : await saveCurrentPlan(controller.signal);
      if (controller.signal.aborted) return;
      const video = await createVideoMutation.mutateAsync({
        matchId,
        playIds: planned.rounds.map((round) => round.round_id),
        mode: 'clean',
        variant: FULL_DEMO_CAPTURE_VARIANT,
        editConfig: fullDemoPlanEdit(approveFullDemo(planned)),
        signal: controller.signal,
      });
      if (controller.signal.aborted) return;
      if (video.status === 'failed') {
        toast.error('La demo completa no ha empezado', {
          description: parseFailureReason(video.failureReason, { fullDemo: true }).message,
        });
      } else if (editVariant !== null && capture?.needed === false) {
        toast('Montaje en cola', {
          description:
            'Studio vuelve a montar el vídeo con las capturas guardadas: CS2 no se abre. La versión que ya tienes se queda en Versiones.',
        });
      } else {
        toast('Demo completa en cola', fullDemoQueueToast(recBusy, planned.warnings));
      }
      router.push(doneHref);
    } catch (failure) {
      if (!controller.signal.aborted) {
        setError(humanErrorText({ error: failure, lead: 'No se pudo poner el vídeo en cola.', codes: FULL_DEMO_ERROR_CODES }));
        setBusy(null);
      }
    } finally {
      if (createRequest.current === controller) createRequest.current = null;
    }
  }

  const chosenRounds = options?.rounds ?? [];
  const voiceAvailability = libraryVoices ?? document?.voice.availability ?? null;
  const orderRounds = fullDemoOrderRounds({
    chosen: chosenRounds,
    planned: document && !dirty ? document.rounds.map((round) => round.source_round_number) : null,
    recap: recap.map((play) => play.round),
  });
  const durationSeconds = plannedDuration ?? estimate?.duration_seconds ?? null;
  const length =
    durationSeconds === null ? null : (capture?.estimate || plannedDuration !== null ? formatVideoDuration : approximateMinutes)(durationSeconds);
  const roundCount = orderRounds.length > 0 ? orderRounds.length : (document?.rounds.length ?? 0);
  const roundsLabel = roundCount > 0 ? `${roundCount} ${roundCount === 1 ? 'ronda' : 'rondas'}` : 'Todas las rondas';
  const assetBusy = (value: boolean): void => setBusy(value ? 'asset' : null);
  const lowSpace = spaceWarning(capture?.space ?? (newSpace?.key === workKey ? newSpace.space : null));
  const captureControl = useCaptureGate({ jobId: matchId, captureNeeded: editVariant === null || capture?.needed === true, hideDiskWarning: lowSpace !== null });
  const editNote = editVariant !== null && capture !== null ? captureNote(capture, roundCount) : null;
  const shownError = error ?? (showMissing && missingFiles ? FULL_DEMO_MISSING_FILES : null);
  let help = editNote ?? 'CS2 se abrirá a pantalla completa para grabar.';
  if (capture?.needed === false) help = editNote ?? 'Se reutilizarán las capturas guardadas.';
  else if (recBusy) help = 'CS2 está ocupado: el vídeo entrará en cola.';
  if (busy === 'asset') help = 'Subiendo y verificando el archivo…';
  if (busy === 'load') help = 'Cargando la preparación guardada…';

  return (
    <>
      <CreationLayout
        stepper={stepper}
        banner={topBanner}
        stageShape="landscape"
        saveStatus={
          draftSaved !== null &&
          (draftSaved ? 'Borrador guardado en este equipo' : <span className="text-(--sp-warning)">No se pudo guardar el borrador</span>)
        }
        stage={
          options ? (
            <FullDemoHudPreview options={options} map={match.map} />
          ) : (
            <div aria-hidden className="aspect-video rounded-[var(--sp-radius-card)] bg-(--sp-surface-card)" />
          )
        }
        actions={
          <FullDemoActionBar
            help={(captureControl.gate.state !== 'ready' && busy === null) || (options === null && error !== null) ? null : help}
            error={shownError}
            back={back}
            cta={
              <>
                <OptionsPanelButton aria-expanded={panel.open} onClick={() => panel.show()} />
                {options === null && busy === null ? (
                  <Button type="button" variant="primary" size="md" onClick={() => setLoadAttempt((attempt) => attempt + 1)}>
                    Reintentar
                  </Button>
                ) : (
                  <CaptureGateSlot control={captureControl}>
                    <Button
                      type="button"
                      variant="primary"
                      size="md"
                      disabled={!ready}
                      loading={busy === 'create'}
                      loadingText="Preparando demo completa…"
                      onClick={() => void create()}
                      className="shrink-0"
                    >
                      {editCtaLabel({ capture, editing: editVariant !== null, fallback: PRODUCE_FULL_CTA })}
                    </Button>
                  </CaptureGateSlot>
                )}
              </>
            }
          />
        }
      >
        <FullDemoSummary
          title={match.player ? `La partida de ${match.player}` : PRODUCE_FULL_TITLE}
          meta={[prettyMapName(match.map), roundsLabel].join(' · ')}
          length={length}
          estimate={estimate}
          estimatedFromRounds={!capture?.estimate && plannedDuration === null}
          estimatedCapture={!capture?.estimate}
          blockers={document?.blockers ?? []}
          warnings={dirty ? [] : (document?.warnings ?? [])}
          notices={
            <>
              {editedDate ? (
                <p className="text-xs text-(--sp-ink-2)">
                  Editas la versión del {editedDate}. La que ya tienes se queda en Versiones.
                </p>
              ) : null}
              {lowSpace ? (
                <p role="status" className="text-xs text-(--sp-warning)">
                  {lowSpace}{' '}
                  <Link href={STORAGE_HREF} className={LINK_CLASS}>
                    Liberar espacio en Almacenamiento
                  </Link>
                </p>
              ) : null}
              {restored ? (
                <p role="status" className="text-xs text-(--sp-ink-2)">
                  {PRODUCE_FULL_DRAFT_RESTORED}{' '}
                  <button
                    type="button"
                    disabled={busy !== null}
                    onClick={startOver}
                    className={cn(LINK_CLASS, 'disabled:opacity-50')}
                  >
                    {PRODUCE_DRAFT_RESET}
                  </button>
                </p>
              ) : null}
            </>
          }
        />
        {options ? (
          <FullDemoHudThumbnails options={options} map={match.map} hud={hud} disabled={busy !== null} />
        ) : null}
      </CreationLayout>

      <FullDemoOptionsPanel
        panel={panel}
        videoKind={videoKind}
        busy={busy !== null}
        status={
          <>
            {[roundsLabel, length, estimate ? formatBytes(estimate.needed_bytes) : null].filter((part) => part !== null).join(' · ')}
            {busy === 'asset' ? <span role="status" className="mt-1 block">Subiendo y verificando el archivo…</span> : null}
            {shownError ? <span role="alert" className="mt-1 block text-(--sp-danger)">{shownError}</span> : null}
          </>
        }
        content={
          options
            ? {
                map: match.map,
                options,
                document,
                onChange: change,
                onAssetBusy: assetBusy,
                uploadSignal,
                hud,
                radarAvailable,
                proPlayers,
                recapRounds: recap.map((play) => play.round),
                orderRounds,
                missingFiles,
                voiceAvailability,
                subtitles,
                briefItems: fullDemoBriefItems({
                  options,
                  voiceAvailability,
                  hookSkipped: !dirty && document !== null && !document.hook,
                  cameraSkipped: !dirty && document !== null && options.second_camera?.enabled === true && !document.second_camera,
                  cameraSummary: {
                    status: cameraCandidates?.status ?? null,
                    loading: cameraLoading,
                    total: visibleCameraChoices.length,
                    selectedCount: selectedCameraCount,
                  },
                }),
                camera: {
                  candidates: cameraCandidates,
                  loading: cameraLoading,
                  loadError: cameraError,
                  libraryMatchId,
                  omitted: capture?.omittedCameras ?? [],
                  onRetryLoad: () => setCameraRetry((count) => count + 1),
                },
                savedStyle: {
                  hasStyle: channelStyle.hasStyle,
                  saving: channelStyle.saving,
                  onApply: () => void channelStyle.applySavedStyle(),
                  onSave: () => void channelStyle.saveCurrentAsStyle(),
                },
              }
            : null
        }
      />
    </>
  );
}
