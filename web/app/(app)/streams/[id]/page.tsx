'use client';

import { use, useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, Film } from 'lucide-react';
import { toast } from 'sonner';
import {
  streamsApi,
  STREAM_VARIANTS,
  type StreamEditPlan,
  type StreamJob,
  type StreamRenderState,
  type StreamVariant,
} from '@/lib/api/streams';
import { clipEditIssue, streamRangesIssue } from '@/lib/clip-edit';
import {
  claimStreamFirstOpen,
  loadStreamDraft,
  reconcileStreamDraftAfterSave,
  saveStreamDraft,
  selectStreamDraftPlan,
  streamEditPlanFingerprint,
} from '@/lib/stream-draft';
import { isCurrentStreamEditorLoad, nextStreamEditorLoad, type StreamEditorLoad } from '@/lib/stream-editor-load';
import { streamRenderCanRetry } from '@/lib/stream-recovery';
import { shouldAutosaveStreamPlan, type AckedStreamPlanFingerprint } from '@/lib/streams/autosave';
import {
  STREAMER_NICK_RE,
  STREAM_OFFLINE_MESSAGE,
  errorMessage,
  fitPlanToSourceDuration,
  isServiceUnavailable,
  streamFailureKind,
  withDefaultStreamTitle,
  withFullSourceMoment,
  type StreamFailureKind,
} from '@/lib/streams/plan';
import { affiliateFamilyLabel, isAffiliateStyle, stylesForFamily } from '@/lib/api/types';
import { STUDIO_POLL_INTERVALS } from '@/lib/studio-query/activity';
import { studioQueryKeys } from '@/lib/studio-query/query-keys';
import { useSaveStreamEditPlanMutation, useStartStreamRenderMutation } from '@/lib/studio-query/use-streams';
import { CREATE_FLOW } from '@/lib/produce/create-flow';
import { STREAMS_HREF } from '@/lib/clips/routes';
import { findingView } from '@/lib/streams/finding';
import { markPicksPending } from '@/lib/streams/pick';
import { streamDocumentTitle, streamTitle } from '@/lib/streams/title';
import { useStudioActivity } from '@/components/providers/studio-activity-provider';
import { useDocumentTitle, useRouteTitle } from '@/components/shell/route-title';
import { Button } from '@/components/ds/button';
import { EmptyState } from '@/components/ds/empty-state';
import { StageMonitor } from '@/components/ds/stage-monitor';
import { WorkspaceSplitLayout } from '@/components/ds/workspace-split-layout';
import { FormatStageArtwork } from '@/components/produce/format-stage-artwork';
import { LoadErrorPanel, OperationProgress } from '@/components/produce/workspace-status';
import { WorkspaceStepper } from '@/components/produce/workspace-stepper';
import { StreamEditor } from '@/components/streams/stream-editor';
import type { StreamAutosaveState } from '@/components/streams/stream-steps-rail';
import { StreamFinding } from '@/components/streams/stream-finding';
import { useFirstPlaySearch } from '@/components/streams/use-first-play-search';

type Stage = 'loading' | 'acquiring' | 'editing' | 'rendering' | 'rendered' | 'failed' | 'missing' | 'error';

type StreamFailure = { kind: StreamFailureKind; reason: string | null };

type RenderPollTarget = {
  jobId: string;
  variant: StreamVariant;
  attemptedPlan: StreamEditPlan;
  announce: boolean;
};

const AUTOSAVE_FAIL_MESSAGE =
  'No se pudieron guardar los cambios. Siguen a salvo en este PC y se reintentará con tu próximo cambio.';
const RENDER_RETRY_PUBLISHED_MESSAGE =
  'La nueva exportación falló. La última versión sigue disponible; revisa los cambios y vuelve a exportar.';
const RENDER_RETRY_SUPERSEDED_MESSAGE = 'El proyecto cambió antes de terminar la exportación. Revísalo y vuelve a exportar.';

export default function StreamEditorPage({ params }: { params: Promise<{ id: string }> }): ReactNode {
  const { id } = use(params);
  const router = useRouter();
  const queryClient = useQueryClient();
  const { windowActive, captureActive, sseConnected } = useStudioActivity();
  const savePlanMutation = useSaveStreamEditPlanMutation();
  const startRenderMutation = useStartStreamRenderMutation();

  const [stage, setStage] = useState<Stage>('loading');
  const [job, setJob] = useState<StreamJob | null>(null);
  const projectTitle = job?.id === id ? streamTitle(job) : undefined;
  useRouteTitle(projectTitle);
  useDocumentTitle(projectTitle ? streamDocumentTitle(projectTitle) : undefined);

  const [plan, setPlan] = useState<StreamEditPlan | null>(null);
  const [renderState, setRenderState] = useState<StreamRenderState | null>(null);
  const [renderedPlan, setRenderedPlan] = useState<StreamEditPlan | null>(null);
  const [renderPollTarget, setRenderPollTarget] = useState<RenderPollTarget | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [failure, setFailure] = useState<StreamFailure | null>(null);
  const [saving, setSaving] = useState(false);
  const [startByHand, setStartByHand] = useState(false);
  const [autosave, setAutosave] = useState<StreamAutosaveState>('saved');

  const autosaveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const autosaveGeneration = useRef(0);
  const autosaveChain = useRef<Promise<void>>(Promise.resolve());
  const autosaveInFlight = useRef(false);
  const autosaveError = useRef<string | null>(null);
  const serverPlanFingerprint = useRef<AckedStreamPlanFingerprint>(null);
  const draftSessionId = useRef('');
  const draftRevision = useRef(0);
  const editorLoad = useRef<StreamEditorLoad>({ generation: 0, jobId: '' });
  const initializedStateRef = useRef<string>('');
  const handledRenderOutcomeRef = useRef<string>('');

  const firstSearch = useFirstPlaySearch(
    job?.id === id ? job : null,
    stage === 'editing' ? plan?.clips.length : undefined,
  );

  const fail = useCallback((message: string) => {
    setRenderPollTarget(null);
    editorLoad.current = nextStreamEditorLoad(editorLoad.current, '');
    setError(message);
    setStage('error');
    setPlan(null);
    setRenderState(null);
    setRenderedPlan(null);
    setFailure(null);
    serverPlanFingerprint.current = null;
  }, []);

  const loadEditor = useCallback(
    async (j: StreamJob, nextStage: 'editing' | 'rendering' = 'editing'): Promise<StreamEditPlan | null> => {
      const requestedLoad = nextStreamEditorLoad(editorLoad.current, j.id);
      editorLoad.current = requestedLoad;
      draftSessionId.current = window.crypto.randomUUID();
      draftRevision.current = 0;
      setJob(j);
      const duration = j.probe?.duration_seconds ?? 0;
      try {
        const browserDraft = typeof window === 'undefined' ? null : loadStreamDraft(window.localStorage, j.id);
        const serverPlan = j.edit_plan ?? (await streamsApi.getEditPlan(j.id));
        if (!isCurrentStreamEditorLoad(requestedLoad, editorLoad.current)) return null;
        serverPlanFingerprint.current = { jobId: j.id, fingerprint: streamEditPlanFingerprint(serverPlan) };
        const selectedPlan =
          nextStage === 'rendering' ? serverPlan : (selectStreamDraftPlan(browserDraft, serverPlan) ?? serverPlan);
        const fittedPlan = fitPlanToSourceDuration(selectedPlan, duration);
        const firstOpen = nextStage === 'editing' && claimStreamFirstOpen(window.localStorage, j.id);
        const startingPlan = firstOpen
          ? withFullSourceMoment({ plan: fittedPlan, durationSeconds: duration, title: streamTitle(j) })
          : fittedPlan;
        if (firstOpen) markPicksPending(window.localStorage, j.id);
        const editorPlan = withDefaultStreamTitle(startingPlan, j.title, nextStage === 'editing');
        setPlan(editorPlan);
        setStage(nextStage);
        return editorPlan;
      } catch (err) {
        if (!isCurrentStreamEditorLoad(requestedLoad, editorLoad.current)) return null;
        fail(errorMessage(err, 'No se pudo abrir el proyecto. Vuelve a intentarlo.'));
        return null;
      }
    },
    [fail],
  );

  const jobQuery = useQuery<StreamJob | null>({
    queryKey: studioQueryKeys.streams.detail(id),
    queryFn: () => streamsApi.getJob(id),
    refetchInterval: (query) => {
      if (!windowActive || query.state.data?.status !== 'acquiring') return false;
      if (sseConnected) return STUDIO_POLL_INTERVALS.sseFallbackMs;
      return captureActive ? STUDIO_POLL_INTERVALS.captureActiveMs : 1200;
    },
  });

  useEffect(() => {
    initializedStateRef.current = '';
    setStage('loading');
    setRenderPollTarget(null);
    return () => {
      editorLoad.current = nextStreamEditorLoad(editorLoad.current, '');
    };
  }, [id]);

  useEffect(() => {
    if (jobQuery.error) {
      fail(
        isServiceUnavailable(jobQuery.error)
          ? STREAM_OFFLINE_MESSAGE
          : errorMessage(jobQuery.error, 'No se pudo abrir ese stream.'),
      );
      return;
    }
    if (jobQuery.isLoading || jobQuery.data === undefined) return;
    const candidate = jobQuery.data;
    if (candidate === null) {
      setStage('missing');
      return;
    }
    if (candidate.status === 'acquiring') {
      setError(null);
      setJob(candidate);
      setStage('acquiring');
      initializedStateRef.current = `${candidate.id}:acquiring`;
      return;
    }
    const initKey = `${candidate.id}:${candidate.status === 'failed' ? 'failed' : 'opened'}`;
    if (initializedStateRef.current === initKey) return;
    initializedStateRef.current = initKey;

    setError(null);
    setJob(candidate);
    if (candidate.status === 'failed') {
      setPlan(null);
      setFailure({ kind: streamFailureKind(candidate), reason: candidate.failure_reason?.trim() || null });
      setStage('failed');
      return;
    }
    const resumesRender = candidate.status === 'rendering' || candidate.status === 'rendered';
    void loadEditor(candidate, resumesRender ? 'rendering' : 'editing').then((loadedPlan) => {
      if (!resumesRender || loadedPlan === null) return;
      handledRenderOutcomeRef.current = '';
      setRenderPollTarget({
        jobId: candidate.id,
        variant: loadedPlan.variant,
        attemptedPlan: loadedPlan,
        announce: candidate.status === 'rendering',
      });
    });
  }, [jobQuery.data, jobQuery.error, jobQuery.isLoading, loadEditor, fail]);

  const renderQuery = useQuery<StreamRenderState>({
    queryKey: studioQueryKeys.streams.renderState(
      renderPollTarget?.jobId ?? id,
      renderPollTarget?.variant ?? 'streamer-vertical-stack-40-60',
    ),
    queryFn: () =>
      streamsApi.getRenderState(
        renderPollTarget?.jobId ?? id,
        renderPollTarget?.variant ?? 'streamer-vertical-stack-40-60',
      ),
    enabled: Boolean(renderPollTarget),
    refetchInterval: (query) => {
      if (!renderPollTarget || !windowActive) return false;
      const status = query.state.data?.status;
      if (status === 'rendered' || status === 'failed') return false;
      if (sseConnected) return STUDIO_POLL_INTERVALS.sseFallbackMs;
      return captureActive ? STUDIO_POLL_INTERVALS.captureActiveMs : 1500;
    },
  });

  useEffect(() => {
    if (!renderPollTarget) return;
    if (renderQuery.error && isServiceUnavailable(renderQuery.error)) {
      setRenderPollTarget(null);
      fail(STREAM_OFFLINE_MESSAGE);
      return;
    }
    const state = renderQuery.data;
    if (!state) return;
    setRenderState(state);

    const outcomeKey = `${renderPollTarget.jobId}:${renderPollTarget.variant}:${state.status}:${renderPollTarget.attemptedPlan.updated_at ?? ''}`;
    if (state.status === 'rendered' && handledRenderOutcomeRef.current !== outcomeKey) {
      handledRenderOutcomeRef.current = outcomeKey;
      const target = renderPollTarget;
      setRenderPollTarget(null);
      void streamsApi
        .getJob(target.jobId)
        .then((refreshedJob) => {
          if (refreshedJob !== null) setJob(refreshedJob);
          return Promise.all([
            queryClient.invalidateQueries({ queryKey: studioQueryKeys.streams.detail(target.jobId) }),
            queryClient.invalidateQueries({ queryKey: studioQueryKeys.streams.list }),
            queryClient.invalidateQueries({ queryKey: studioQueryKeys.videos.all }),
          ]);
        })
        .catch(() => undefined);
      setRenderedPlan(target.attemptedPlan);
      setStage('rendered');
      if (target.announce) {
        const videoCount = state.videos?.length ?? 0;
        if (videoCount > 0) {
          toast.success(videoCount === 1 ? '1 Short listo' : `${videoCount} Shorts listos`, {
            position: 'top-right',
          });
        } else {
          toast.error('No se generó ningún vídeo', {
            position: 'top-right',
            description: 'Vuelve a exportar para intentarlo de nuevo.',
          });
        }
      }
      return;
    }

    if (state.status === 'failed' && handledRenderOutcomeRef.current !== outcomeKey) {
      handledRenderOutcomeRef.current = outcomeKey;
      setRenderPollTarget(null);
      if (streamRenderCanRetry(state)) {
        setStage('editing');
        setError(state.published ? RENDER_RETRY_PUBLISHED_MESSAGE : RENDER_RETRY_SUPERSEDED_MESSAGE);
        return;
      }
      setStage('failed');
      setFailure({ kind: 'render', reason: state.error?.trim() || null });
    }
  }, [renderPollTarget, renderQuery.data, renderQuery.error, queryClient, fail]);

  const createShorts = useCallback(async () => {
    if (!job || !plan) return;
    const fittedPlan = fitPlanToSourceDuration(plan, job.probe?.duration_seconds ?? 0);
    const rangeIssue = streamRangesIssue(fittedPlan.clips, job.probe?.duration_seconds ?? 0);
    if (rangeIssue !== null) {
      setError(rangeIssue);
      return;
    }
    const needsFaceCrop =
      STREAM_VARIANTS.find((variant) => variant.value === fittedPlan.variant)?.needsFaceCrop ?? false;
    if (needsFaceCrop && fittedPlan.face_crop_reviewed !== true) {
      setError('Ajusta y confirma el encuadre de tu cámara en «Ajustar aspecto» antes de exportar.');
      return;
    }
    if (!STREAMER_NICK_RE.test(fittedPlan.streamer_banner?.nick?.trim() ?? '')) {
      setError('El nick debe tener hasta 25 letras, números o guiones bajos.');
      return;
    }
    const keyDropFamily = fittedPlan.keydrop_banner?.family?.trim() ?? '';
    const keyDropStyle = fittedPlan.keydrop_banner?.style?.trim() ?? '';
    if (keyDropStyle && !isAffiliateStyle(keyDropFamily, keyDropStyle)) {
      const names = stylesForFamily(keyDropFamily).map((entry) => entry.label).join(', ');
      const familyName = affiliateFamilyLabel(keyDropFamily, keyDropStyle) || 'afiliado';
      setError(`Elige un estilo ${familyName} válido (${names}).`);
      return;
    }
    const keyDropCode = fittedPlan.keydrop_banner?.code?.trim() ?? '';
    if (keyDropCode !== '' && !/^[A-Za-z0-9][A-Za-z0-9_-]{0,15}$/.test(keyDropCode)) {
      setError('El código de afiliado debe tener entre 1 y 16 letras, números, guiones o guiones bajos.');
      return;
    }
    const editIssue = clipEditIssue(fittedPlan.clips);
    if (editIssue !== null) {
      setError(editIssue);
      return;
    }
    setError(null);
    setSaving(true);
    let priorRenderState: StreamRenderState | null = null;
    let appliedOptimisticRenderState = false;
    try {
      autosaveGeneration.current += 1;
      if (autosaveTimer.current !== null) {
        clearTimeout(autosaveTimer.current);
        autosaveTimer.current = null;
      }
      await autosaveChain.current.catch(() => undefined);
      const submittedRevision = { editorSessionId: draftSessionId.current, revision: draftRevision.current };
      const saved = await savePlanMutation.mutateAsync({ jobId: job.id, plan: fittedPlan });
      if (typeof window !== 'undefined') {
        reconcileStreamDraftAfterSave(window.localStorage, job.id, fittedPlan, saved, submittedRevision);
      }
      serverPlanFingerprint.current = { jobId: job.id, fingerprint: streamEditPlanFingerprint(saved) };
      autosaveError.current = null;
      setPlan(saved);
      setAutosave('saved');
      if (!saved.updated_at) {
        setError('No se pudieron verificar los cambios guardados. Vuelve a exportar.');
        return;
      }
      setStage('rendering');
      setRenderState((previous) => {
        priorRenderState = previous;
        appliedOptimisticRenderState = true;
        return previous && (previous.published || previous.status === 'rendered')
          ? { ...previous, published: true, status: 'queued' }
          : { status: 'queued', videos: [] };
      });
      await startRenderMutation.mutateAsync({
        jobId: job.id,
        variant: saved.variant,
        expectedEditPlanUpdatedAt: saved.updated_at,
      });
      handledRenderOutcomeRef.current = '';
      setRenderPollTarget({
        jobId: job.id,
        variant: saved.variant,
        attemptedPlan: saved,
        announce: true,
      });
    } catch (err) {
      setStage('editing');
      if (appliedOptimisticRenderState) setRenderState(priorRenderState);
      setError(errorMessage(err, 'No se pudo iniciar la exportación.'));
    } finally {
      setSaving(false);
    }
  }, [job, plan, savePlanMutation, startRenderMutation]);

  useEffect(() => {
    if (!job || !plan || (stage !== 'editing' && stage !== 'rendered')) return;
    const revision = ++draftRevision.current;
    const submittedRevision = { editorSessionId: draftSessionId.current, revision };
    const requestedLoad = editorLoad.current;
    const fingerprint = streamEditPlanFingerprint(plan);
    if (typeof window !== 'undefined') {
      saveStreamDraft(
        window.localStorage,
        job.id,
        plan,
        undefined,
        serverPlanFingerprint.current?.jobId === job.id ? serverPlanFingerprint.current.fingerprint : fingerprint,
        submittedRevision,
      );
    }
    if (!shouldAutosaveStreamPlan(job.id, fingerprint, serverPlanFingerprint.current, autosaveInFlight.current)) return;
    const generation = ++autosaveGeneration.current;
    if (autosaveTimer.current !== null) clearTimeout(autosaveTimer.current);
    autosaveTimer.current = setTimeout(() => {
      autosaveTimer.current = null;
      setAutosave('saving');
      autosaveChain.current = autosaveChain.current
        .catch(() => undefined)
        .then(async () => {
          if (autosaveGeneration.current !== generation) return;
          autosaveInFlight.current = true;
          let saved: StreamEditPlan;
          try {
            saved = await streamsApi.putEditPlan(job.id, plan);
          } finally {
            autosaveInFlight.current = false;
          }
          if (typeof window !== 'undefined') {
            reconcileStreamDraftAfterSave(window.localStorage, job.id, plan, saved, submittedRevision);
          }
          if (isCurrentStreamEditorLoad(requestedLoad, editorLoad.current)) {
            serverPlanFingerprint.current = { jobId: job.id, fingerprint: streamEditPlanFingerprint(saved) };
          }
          if (autosaveGeneration.current !== generation) return;
          setAutosave('saved');
          if (autosaveError.current !== null) {
            const stale = autosaveError.current;
            autosaveError.current = null;
            setError((current) => (current === stale ? null : current));
          }
        })
        .catch((err: unknown) => {
          if (autosaveGeneration.current !== generation) return;
          const message = errorMessage(err, AUTOSAVE_FAIL_MESSAGE);
          autosaveError.current = message;
          setAutosave('failed');
          setError(message);
        });
    }, 500);
    return () => {
      if (autosaveTimer.current !== null) {
        clearTimeout(autosaveTimer.current);
        autosaveTimer.current = null;
      }
    };
  }, [job, plan, stage]);

  const goBack = useCallback(() => router.push(STREAMS_HREF), [router]);

  const reopenFailedRender = useCallback(() => {
    if (!job) return;
    setFailure(null);
    setRenderState(null);
    if (plan !== null) setStage('editing');
    else void loadEditor(job, 'editing');
  }, [job, plan, loadEditor]);

  if (stage === 'loading') {
    return (
      <WorkspaceSplitLayout
        stepper={<WorkspaceStepper flow={CREATE_FLOW.stream} step={1} backHref={STREAMS_HREF} backLabel="Tus proyectos" />}
        stage={
          <StageMonitor aspect="16:9" title="Clips de stream" subtitle="Cargando proyecto">
            <FormatStageArtwork format="stream" />
          </StageMonitor>
        }
        inspector={<OperationProgress stage="Abriendo el stream" detail="Cargando cortes y borrador local." />}
      />
    );
  }

  if (stage === 'missing') {
    return (
      <WorkspaceSplitLayout
        stepper={<WorkspaceStepper flow={CREATE_FLOW.stream} step={0} backHref={STREAMS_HREF} backLabel="Tus proyectos" />}
        stage={
          <StageMonitor aspect="16:9" title="Clips de stream" subtitle="Proyecto no encontrado">
            <FormatStageArtwork format="stream" />
          </StageMonitor>
        }
        inspector={
          <EmptyState
            icon={<Film className="size-6" />}
            title="Ese stream ya no está"
            description="El trabajo no existe o se ha borrado. Vuelve a la lista para traer otro vídeo."
            action={
              <Button asChild variant="primary">
                <Link href={STREAMS_HREF}>Volver a Clips de stream</Link>
              </Button>
            }
          />
        }
      />
    );
  }

  if (stage === 'error') {
    return (
      <WorkspaceSplitLayout
        stepper={<WorkspaceStepper flow={CREATE_FLOW.stream} step={0} backHref={STREAMS_HREF} backLabel="Tus proyectos" />}
        stage={
          <StageMonitor aspect="16:9" title="Clips de stream" subtitle="Error al abrir">
            <FormatStageArtwork format="stream" />
          </StageMonitor>
        }
        inspector={
          <LoadErrorPanel
            title="No se pudo abrir el stream"
            error={error ?? 'Algo salió mal.'}
            onRetry={() => {
              initializedStateRef.current = '';
              void jobQuery.refetch();
            }}
            actions={
              <Button asChild variant="secondary">
                <Link href={STREAMS_HREF}>Tus proyectos</Link>
              </Button>
            }
          />
        }
      />
    );
  }

  if (stage === 'acquiring' || (stage === 'editing' && job && firstSearch.searching)) {
    const downloading = stage === 'acquiring';
    const search = job?.source_kind !== 'clip';
    return (
      <StreamFinding
        stepper={<WorkspaceStepper flow={CREATE_FLOW.stream} step={0} backHref={STREAMS_HREF} backLabel="Tus proyectos" />}
        heading={!downloading || job?.source_kind === 'vod' ? 'Buscando tus jugadas' : 'Trayendo el vídeo'}
        title={job?.title?.trim() || 'Stream sin título'}
        view={findingView(
          downloading
            ? { kind: 'download', search, download: job?.download_progress }
            : { kind: 'search', downloaded: Boolean(job?.source_url), progress: firstSearch.scan?.progress ?? 0 },
        )}
        plays={downloading ? [] : (firstSearch.scan?.plays ?? [])}
        durationSeconds={job?.probe?.duration_seconds ?? 0}
        actions={
          downloading ? null : (
            <Button
              type="button"
              variant="secondary"
              onClick={() => {
                setStartByHand(true);
                firstSearch.skip();
              }}
            >
              Marcar momentos a mano
            </Button>
          )
        }
      />
    );
  }

  if (stage === 'failed') {
    const renderFailed = failure?.kind === 'render';
    return (
      <WorkspaceSplitLayout
        stepper={<WorkspaceStepper flow={CREATE_FLOW.stream} step={1} backHref={STREAMS_HREF} backLabel="Tus proyectos" />}
        stage={
          <StageMonitor aspect="16:9" title={job?.title?.trim() || 'Clips de stream'} subtitle="Error de procesamiento">
            <FormatStageArtwork format="stream" />
          </StageMonitor>
        }
        inspector={
          <div role="alert" className="flex flex-col gap-4">
            <EmptyState
              icon={<AlertTriangle className="size-6 text-(--sp-danger)" />}
              title={renderFailed ? 'No se pudieron crear los Shorts' : 'No se pudo traer el vídeo'}
              description={
                renderFailed
                  ? 'La exportación falló y no se creó ningún Short. Tu proyecto sigue intacto: vuelve al editor y exporta de nuevo.'
                  : (failure?.reason ?? 'No se pudo obtener el vídeo de origen. Revisa el enlace y vuelve a importarlo.')
              }
              action={
                renderFailed ? (
                  <Button type="button" variant="primary" onClick={reopenFailedRender}>
                    Volver al editor
                  </Button>
                ) : (
                  <Button type="button" variant="primary" onClick={goBack}>
                    Importar otro vídeo
                  </Button>
                )
              }
              secondaryAction={
                renderFailed ? (
                  <Button type="button" variant="secondary" onClick={goBack}>
                    Tus proyectos
                  </Button>
                ) : undefined
              }
            />
            {renderFailed && failure?.reason ? (
              <details className="rounded-[var(--sp-radius-control)] border border-(--sp-hairline) bg-(--sp-surface-card) p-3 text-xs text-(--sp-ink-3)">
                <summary className="cursor-pointer select-none font-medium text-(--sp-ink-2)">Detalle técnico</summary>
                <p className="mt-2 max-h-48 overflow-y-auto break-words font-mono">{failure.reason}</p>
              </details>
            ) : null}
          </div>
        }
      />
    );
  }

  if (!job || !plan) return null;

  return (
    <StreamEditor
      job={job}
      plan={plan}
      onPlanChange={setPlan}
      stage={stage}
      renderState={renderState}
      renderedPlan={renderedPlan}
      error={error}
      saving={saving}
      autosave={autosave}
      onCreate={() => void createShorts()}
      onBack={goBack}
      startByHand={startByHand}
    />
  );
}
