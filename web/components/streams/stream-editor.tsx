'use client';

import { useCallback, useEffect, useMemo, useRef, useState, type ComponentProps, type ReactNode } from 'react';
import {
  streamVariantMeta,
  streamsApi,
  type NormalizedRect,
  type StreamClipRange,
  type StreamEditPlan,
  type StreamJob,
  type StreamPlay,
  type StreamRenderState,
  type StreamVariant,
} from '@/lib/api/streams';
import { isKeyDropBannerStyle } from '@/lib/api/types';
import { streamPlaybackItem } from '@/lib/api/playback';
import { keyDropPreviewSourceSeconds } from '@/lib/stream-preview';
import {
  formatStreamClock,
  clipOutputDuration,
  planFingerprint,
  resolveFaceCrop,
  streamSourceLabel,
} from '@/lib/streams/plan';
import { PLAYBACK_STATUS, type PlaybackStatus } from '@/lib/playback-session';
import { STREAM_PLAYBACK_MODE, streamPlaybackIndex, type StreamPlaybackMode } from '@/lib/stream-playback';
import {
  STREAM_STEP,
  STREAM_STEP_LABEL,
  streamCtaLabel,
  streamEditorSteps,
  streamFooterLabels,
  streamPlanBlocker,
  streamPreviewGroup,
  streamRenderQueued,
  streamTimelineLabel,
  type StreamStep,
} from '@/lib/streams/editor';
import { useSongs } from '@/lib/studio-query/use-videos';
import { streamRangesIssue } from '@/lib/clip-edit';
import { streamMusicOffsets, streamPlanShorts, type StreamShort } from '@/lib/streams/groups';
import { recordRendererError } from '@/lib/desktop-telemetry';
import { fetchStreamTranscript } from '@/lib/streams/subtitles';
import { momentZoomWindow } from '@/lib/streams/moment-edges';
import { MOMENTS_KEY } from '@/lib/streams/moments-keys';
import { timelineSeekKeepsPlayback } from '@/lib/streams/timeline';
import { streamTitle } from '@/lib/streams/title';
import { withoutWarmup } from '@/lib/streams/warmup';
import { WorkspaceSplitLayout } from '@/components/ds/workspace-split-layout';
import { StreamFrameSession } from '@/components/streams/stream-frame-session';
import { StreamStepsRail, type StreamAutosaveState } from '@/components/streams/stream-steps-rail';
import { StreamMonitor } from '@/components/streams/stream-monitor';
import type { StreamPreview } from '@/components/streams/stream-preview';
import { StreamFaceStage } from '@/components/streams/stream-face-stage';
import { StreamSourceTimeline } from '@/components/streams/stream-source-timeline';
import { StreamStepPanel } from '@/components/streams/stream-step-panel';
import { StreamFooter } from '@/components/streams/stream-footer';
import { StreamSaveButton } from '@/components/streams/stream-save-button';
import { streamBannerActions } from '@/components/streams/stream-banner-actions';
import { StreamLookStep } from '@/components/streams/stream-look-step';
import { clipStretch } from '@/components/streams/stream-subtitles-panel';
import { StreamMomentsStep } from '@/components/streams/stream-moments-step';
import { StreamPickStep } from '@/components/streams/stream-pick-step';
import { StreamResultsStep, StreamResultVideo } from '@/components/streams/stream-results-step';
import { StreamReviewStep } from '@/components/streams/stream-review-step';
import { useStreamMoments } from '@/components/streams/use-stream-moments';
import { useIgnoreWarmup } from '@/components/streams/warmup-switch';

export function StreamEditor({
  job,
  plan,
  onPlanChange,
  stage,
  renderState,
  renderedPlan,
  error,
  saving,
  autosave,
  onCreate,
  onBack,
  startByHand,
}: {
  job: StreamJob;
  plan: StreamEditPlan;
  onPlanChange: (plan: StreamEditPlan) => void;
  stage: 'editing' | 'rendering' | 'rendered';
  renderState: StreamRenderState | null;
  renderedPlan: StreamEditPlan | null;
  error: string | null;
  saving: boolean;
  autosave: StreamAutosaveState;
  onCreate: () => void;
  onBack: () => void;
  startByHand: boolean;
}): ReactNode {
  const videoSrc = streamsApi.sourceUrl(job.id);
  const variantMeta = streamVariantMeta(plan.variant);
  const planStale = useMemo(
    () => renderedPlan !== null && planFingerprint(renderedPlan) !== planFingerprint(plan),
    [renderedPlan, plan],
  );
  const renderKey = renderState?.videos?.[0]?.key ?? '';
  const [subtitlesStale, setSubtitlesStale] = useState({ renderKey, stale: false });
  const reportSubtitlesStale = useCallback(
    (next: boolean) =>
      setSubtitlesStale((current) =>
        current.renderKey === renderKey && current.stale === next ? current : { renderKey, stale: next },
      ),
    [renderKey],
  );
  useEffect(() => {
    let active = true;
    fetchStreamTranscript(job.id).then(
      (transcript) => {
        if (active) reportSubtitlesStale(transcript.stale.shorts);
      },
      () => undefined,
    );
    return () => {
      active = false;
    };
  }, [job.id, reportSubtitlesStale]);
  const stale = planStale || (renderedPlan !== null && subtitlesStale.renderKey === renderKey && subtitlesStale.stale);
  const hasRender = renderedPlan !== null && (stage === 'rendered' || renderState?.published === true);

  const probedDuration = job.probe?.duration_seconds ?? 0;
  const sourceDuration = Number.isFinite(probedDuration) && probedDuration > 0 ? probedDuration : 0;

  const [requestedStep, setActiveStep] = useState<StreamStep>(() => {
    if (hasRender) return STREAM_STEP.results;
    return job.source_kind !== 'vod' && plan.clips.length > 0 ? STREAM_STEP.layout : STREAM_STEP.cuts;
  });
  const [byHand, setByHand] = useState(startByHand || job.source_kind !== 'vod');
  const activeStep =
    requestedStep === STREAM_STEP.results && stage === 'editing' && !hasRender ? STREAM_STEP.review : requestedStep;
  const [selectedClipId, setSelectedClipId] = useState<string | null>(plan.clips[0]?.id ?? null);
  const resultVideos = renderState?.videos ?? [];
  const shorts = useMemo(() => streamPlanShorts(plan), [plan]);
  const selectedShort = shorts.find((s) => s.clips.some((c) => c.id === selectedClipId)) ?? shorts[0];
  const selectedClip = plan.clips.find((c) => c.id === selectedClipId) ?? selectedShort?.clips[0];
  const selectedVideoId = selectedShort?.id ?? selectedClipId;
  const resultIndex = Math.max(
    0,
    resultVideos.findIndex((v) => v.clip_id === selectedVideoId),
  );
  const resultClip = resultVideos[resultIndex];
  const resultTitle = resultClip?.title || `Short ${resultIndex + 1}`;
  const resultOutput =
    renderedPlan && resultClip
      ? job.rendered_outputs?.find(
          (output) => output.variant === renderedPlan.variant && output.clip_id === resultClip.clip_id,
        )
      : undefined;
  const resultPosterUrl = resultOutput ? streamPlaybackItem(job, resultOutput)?.posterUrl : undefined;
  const [resultPreviewOpen, setResultPreviewOpen] = useState(false);
  const hasRenderedVideos = hasRender && resultVideos.length > 0;
  const [playbackMode, setPlaybackMode] = useState<StreamPlaybackMode>(
    requestedStep === STREAM_STEP.layout ? STREAM_PLAYBACK_MODE.selected : STREAM_PLAYBACK_MODE.source,
  );
  const openingSeconds = requestedStep === STREAM_STEP.layout ? (plan.clips[0]?.start_seconds ?? 0) : 0;
  const [previewSeconds, setPreviewSeconds] = useState(openingSeconds);
  const previewSecondsRef = useRef(previewSeconds);
  previewSecondsRef.current = previewSeconds;
  const [previewPlaying, setPreviewPlaying] = useState(false);
  const [playbackStatus, setPlaybackStatus] = useState<PlaybackStatus>(PLAYBACK_STATUS.loading);
  const [previewSeek, setPreviewSeek] = useState({ seconds: openingSeconds, revision: 0 });
  const [playbackLoop, setPlaybackLoop] = useState(false);
  const [playbackClipId, setPlaybackClipId] = useState(selectedClipId);
  const [previewError, setPreviewError] = useState<string | null>(null);
  const [previewReload, setPreviewReload] = useState(0);
  const previewGroup = streamPreviewGroup(activeStep, selectedShort);
  const groupPlaying = previewGroup && playbackMode === STREAM_PLAYBACK_MODE.selected ? previewGroup : undefined;
  const [previewPlay, setPreviewPlay] = useState<{ play: StreamPlay; range: StreamClipRange } | null>(null);
  const [foundPlays, setFoundPlays] = useState<readonly StreamPlay[]>([]);
  const [ignoreWarmup] = useIgnoreWarmup();
  const { plays: shownPlays } = withoutWarmup(foundPlays, ignoreWarmup);
  const [zoomed, setZoomed] = useState(false);
  const [cameraVariant, setCameraVariant] = useState<StreamVariant>(
    variantMeta.needsFaceCrop ? plan.variant : 'streamer-vertical-stack-40-60',
  );
  const cutsStep = activeStep === STREAM_STEP.cuts;
  const previewing = cutsStep && playbackMode === STREAM_PLAYBACK_MODE.selected ? previewPlay : null;
  const groupClips = groupPlaying?.clips;
  const playbackClips = useMemo(
    () => {
      if (previewing) return [previewing.range];
      if (groupClips) return groupClips;
      if (!cutsStep && playbackMode === STREAM_PLAYBACK_MODE.sequence) return shorts.flatMap((short) => short.clips);
      return plan.clips;
    },
    [previewing, groupClips, plan.clips, cutsStep, playbackMode, shorts],
  );
  const sessionMode = groupPlaying ? STREAM_PLAYBACK_MODE.sequence : playbackMode;
  const sessionClipId = previewing?.range.id ?? selectedClip?.id ?? null;
  const playbackClock = useMemo(() => {
    if (sessionMode === STREAM_PLAYBACK_MODE.source) return { elapsed: previewSeconds, duration: sourceDuration };
    const activeIndex = streamPlaybackIndex(playbackClips, playbackClipId ?? sessionClipId);
    const active = playbackClips[activeIndex];
    if (!active) return { elapsed: 0, duration: 0 };
    const activeElapsed =
      Math.max(0, Math.min(previewSeconds, active.end_seconds) - active.start_seconds) / (active.edit?.speed ?? 1);
    if (sessionMode === STREAM_PLAYBACK_MODE.selected) {
      return { elapsed: activeElapsed, duration: clipOutputDuration(active) };
    }
    const prior = playbackClips.slice(0, activeIndex).reduce((sum, clip) => sum + clipOutputDuration(clip), 0);
    return {
      elapsed: prior + activeElapsed,
      duration: playbackClips.reduce((sum, clip) => sum + clipOutputDuration(clip), 0),
    };
  }, [playbackClipId, sessionMode, playbackClips, previewSeconds, sessionClipId, sourceDuration]);
  const musicOffsets = useMemo(() => streamMusicOffsets(shorts), [shorts]);

  const songsQuery = useSongs();
  const songs = useMemo(() => songsQuery.data ?? (songsQuery.isError ? [] : null), [songsQuery.data, songsQuery.isError]);
  const previewMusic = useMemo(() => {
    const song = songs?.find((entry) => entry.id === plan.music?.key);
    return song?.previewUrl ? { url: song.previewUrl, volume: plan.music?.volume ?? 0.25 } : null;
  }, [songs, plan.music?.key, plan.music?.volume]);

  useEffect(() => {
    if (stage === 'rendering' || stage === 'rendered') {
      setActiveStep(STREAM_STEP.results);
      setPreviewPlaying(false);
    }
  }, [stage]);

  const busy = stage === 'rendering' || saving;

  const faceCrop = resolveFaceCrop(plan.face_crop);
  const setFaceCrop = (rect: NormalizedRect) => onPlanChange({ ...plan, face_crop: rect, face_crop_reviewed: true });
  function navigateStep(step: StreamStep) {
    setResultPreviewOpen(false);
    setPreviewPlaying(false);
    setPreviewPlay(null);
    setActiveStep(step);
    setPlaybackMode(step === 'cuts' ? STREAM_PLAYBACK_MODE.source : STREAM_PLAYBACK_MODE.selected);
    const first = streamPreviewGroup(step, selectedShort)?.clips[0];
    if (first) seek(first.start_seconds);
  }
  function seek(seconds: number) {
    const bounded = Math.max(0, Math.min(sourceDuration, seconds));
    setPreviewSeconds(bounded);
    setPreviewSeek((previous) => ({ seconds: bounded, revision: previous.revision + 1 }));
  }
  function playSelected() {
    const first = previewGroup?.clips[0] ?? selectedClip;
    if (!first) return;
    setPreviewPlay(null);
    setPlaybackMode(STREAM_PLAYBACK_MODE.selected);
    setPreviewError(null);
    seek(first.start_seconds);
    setPreviewPlaying(true);
  }
  function watchPlay(play: StreamPlay) {
    setZoomed(false);
    setPreviewPlay({ play, range: { id: `play:${play.id}`, start_seconds: play.start_seconds, end_seconds: play.end_seconds } });
    setPlaybackMode(STREAM_PLAYBACK_MODE.selected);
    setPreviewError(null);
    seek(play.start_seconds);
    setPreviewPlaying(true);
  }
  function playAllMoments() {
    const [first] = plan.clips;
    if (!first) return;
    setZoomed(false);
    setPreviewPlay(null);
    setSelectedClipId(first.id);
    setPlaybackMode(STREAM_PLAYBACK_MODE.sequence);
    setPreviewError(null);
    seek(first.start_seconds);
    setPreviewPlaying(true);
  }

  const revealKeyDropOnPreview = (start: number, end: number) => {
    setPreviewPlaying(false);
    seek(keyDropPreviewSourceSeconds(plan.clips, previewSecondsRef.current, start, end));
  };
  const banners = streamBannerActions({ job, plan, onPlanChange, revealKeyDrop: revealKeyDropOnPreview });
  const { bannerPlatform, keyDropStart, keyDropEnd, setKeyDropPosition, setStreamerPosition } = banners;

  const moments = useStreamMoments({
    job,
    plan,
    sourceDuration,
    onPlanChange,
    focusClip: (clip: StreamClipRange) => {
      setPreviewPlay(null);
      setZoomed(true);
      setSelectedClipId(clip.id);
      setPlaybackMode(STREAM_PLAYBACK_MODE.selected);
      seek(clip.start_seconds);
    },
    clearSelection: () => {
      setPreviewPlay(null);
      setSelectedClipId(null);
      setPlaybackMode('source');
      setPreviewPlaying(false);
    },
    showEdge: (seconds: number) => {
      setPreviewPlay(null);
      setPreviewPlaying(false);
      setPlaybackMode(STREAM_PLAYBACK_MODE.source);
      seek(seconds);
    },
    showWholeVideo: () => setZoomed(false),
  });
  const zoomClip = cutsStep && zoomed ? selectedClip : undefined;
  const selectClip = moments.selectClip;
  const playMoment = (clip: StreamClipRange) => {
    selectClip(clip);
    setPreviewError(null);
    setPreviewPlaying(true);
  };
  const selectShort = (short: StreamShort) => {
    const [first] = short.clips;
    if (!first) return;
    setPreviewPlaying(false);
    selectClip(first);
  };

  const musicKey = plan.music?.key ?? '';
  const musicLabel = songs?.find((song) => song.id === musicKey)?.title ?? musicKey;
  const steps = streamEditorSteps({ plan, musicLabel, renderState, stale, rendering: stage === 'rendering' });
  const activeClip =
    plan.clips.find((c) => previewSeconds >= c.start_seconds && previewSeconds < c.end_seconds) ??
    plan.clips.find((c) => c.id === selectedClipId);
  const clipProgress =
    activeClip && activeClip.end_seconds > activeClip.start_seconds
      ? ((previewSeconds - activeClip.start_seconds) / (activeClip.end_seconds - activeClip.start_seconds)) * 100
      : 0;
  const rangesIssue = plan.clips.length > 0 ? streamRangesIssue(plan.clips, sourceDuration) : null;
  const ctaLabel =
    rangesIssue && activeStep === 'review'
      ? 'Corregir momentos →'
      : streamCtaLabel({
          plan,
          rendering: stage === 'rendering',
          queued: streamRenderQueued(renderState),
          hasRender: hasRenderedVideos,
          activeStep,
          stale,
        });
  const blocker = rangesIssue ? STREAM_STEP.cuts : streamPlanBlocker(plan);
  const faceMissing = activeStep === STREAM_STEP.layout && streamPlanBlocker(plan) === 'layout';
  const ctaDisabled = busy || faceMissing || (activeStep === 'cuts' && (!plan.clips.length || rangesIssue !== null));
  const panelTitle = STREAM_STEP_LABEL[activeStep];
  const footer = streamFooterLabels({ step: activeStep, plan, stale, sourceDuration });
  const sourceMeta = [
    streamSourceLabel(job.source_url) ?? 'Archivo local',
    sourceDuration > 0 ? formatStreamClock(sourceDuration) : null,
  ]
    .filter((part): part is string => part !== null)
    .join(' · ');

  const timelineClipId = playbackMode === STREAM_PLAYBACK_MODE.sequence ? (playbackClipId ?? sessionClipId) : sessionClipId;
  let watchingLabel = 'Vídeo original';
  if (previewing) watchingLabel = `Jugada · ${previewing.play.label}`;
  else if (sessionMode === STREAM_PLAYBACK_MODE.sequence) watchingLabel = 'Todos tus momentos seguidos';
  else if (sessionMode === STREAM_PLAYBACK_MODE.selected && selectedClip) watchingLabel = selectedClip.title?.trim() || 'Tu momento';
  const canPlay =
    !busy &&
    sourceDuration > 0 &&
    (playbackMode === STREAM_PLAYBACK_MODE.source || streamPlaybackIndex(playbackClips, sessionClipId) >= 0);
  const togglePlay = () => {
    if (!canPlay) return;
    setPreviewError(null);
    setPreviewPlaying((current) => !current);
  };

  const previewProps: ComponentProps<typeof StreamPreview> = {
    variant: plan.variant,
    faceCrop,
    gameplayCrop: plan.gameplay_crop,
    clips: playbackClips,
    activeClipId: playbackClipId ?? sessionClipId ?? undefined,
    frameSeconds: previewSeconds,
    streamerNick: plan.streamer_banner?.nick?.trim(),
    streamerPlatform: bannerPlatform,
    streamerPositionY: plan.streamer_banner?.position_y,
    streamerSlideEnabled: plan.streamer_banner?.slide_enabled,
    keyDropFamily: plan.keydrop_banner?.family ?? '',
    keyDropStyle: isKeyDropBannerStyle(plan.keydrop_banner?.style) ? plan.keydrop_banner.style : '',
    keyDropCode: plan.keydrop_banner?.code,
    keyDropPositionY: plan.keydrop_banner?.position_y,
    keyDropSlideEnabled: plan.keydrop_banner?.slide_enabled,
    keyDropStartSeconds: keyDropStart,
    keyDropEndSeconds: keyDropEnd,
    onKeyDropPositionChange: busy ? undefined : setKeyDropPosition,
    onStreamerPositionChange: setStreamerPosition,
    disabled: busy,
    playheadPercent: clipProgress,
    className: 'h-full w-auto min-h-[120px]',
  };

  const retryPreview = () => {
    setPreviewError(null);
    setPreviewReload((current) => current + 1);
  };
  const monitor = (
    <StreamMonitor
      preview={previewProps}
      elapsedSeconds={playbackClock.elapsed}
      playbackDuration={playbackClock.duration}
      playing={previewPlaying}
      status={playbackStatus}
      canPlay={canPlay}
      mode={playbackMode}
      hasSelection={!!selectedClip}
      clipCount={shorts.length}
      onModeChange={(mode) => {
        setPreviewPlaying(false);
        setPlaybackMode(mode);
        const first = previewGroup?.clips[0] ?? selectedClip;
        if (mode === STREAM_PLAYBACK_MODE.selected && first) seek(first.start_seconds);
        const start = shorts[0]?.clips[0];
        if (mode === STREAM_PLAYBACK_MODE.sequence && start) seek(start.start_seconds);
      }}
      loop={playbackLoop}
      onLoopChange={setPlaybackLoop}
      previewError={previewError}
      onTogglePlay={togglePlay}
      onRetry={retryPreview}
      watching={cutsStep ? watchingLabel : undefined}
      playShortcut={cutsStep ? MOMENTS_KEY.play : undefined}
    />
  );

  const timeline = (
    <StreamSourceTimeline
      clips={plan.clips}
      plays={cutsStep && job.source_kind === 'vod' ? shownPlays : []}
      activePlayId={previewing?.play.id ?? null}
      onWatchPlay={watchPlay}
      label={streamTimelineLabel({
        mode: playbackMode,
        shorts,
        clipId: previewing ? null : timelineClipId,
        moments: cutsStep ? plan.clips : undefined,
      })}
      sourceDuration={sourceDuration}
      selectedClipIds={selectedShort?.clips.map((clip) => clip.id) ?? []}
      playheadSeconds={previewSeconds}
      disabled={busy}
      zoom={
        zoomClip
          ? {
              clipId: zoomClip.id,
              window: momentZoomWindow(zoomClip, sourceDuration),
              onEdgeDrag: ({ edge, seconds }) => moments.moveEdge({ clipId: zoomClip.id, edge, seconds }),
              onShowAll: () => setZoomed(false),
            }
          : undefined
      }
      onSeek={(seconds) => {
        const keeps = timelineSeekKeepsPlayback({
          mode: sessionMode,
          seconds,
          preview: previewing?.range ?? null,
          selected: selectedClip,
          clips: playbackClips,
        });
        if (!keeps) {
          setPreviewPlay(null);
          setPlaybackMode(STREAM_PLAYBACK_MODE.source);
        }
        seek(seconds);
      }}
      onSelect={selectClip}
    />
  );

  const stepsRail = (
    <StreamStepsRail
      steps={steps}
      activeStep={activeStep}
      sourceTitle={streamTitle(job)}
      sourceMeta={sourceMeta}
      autosave={autosave}
      onSelectStep={navigateStep}
    />
  );

  let backLabel = 'Atrás';
  if (cutsStep && byHand && job.source_kind === 'vod') backLabel = 'Volver a las jugadas';
  else if (activeStep === 'cuts' || activeStep === 'results') backLabel = 'Tus proyectos';

  const footerBar = (
    <StreamFooter
      error={error}
      countLabel={footer.count}
      summary={footer.summary}
      ctaLabel={ctaLabel}
      ctaDisabled={ctaDisabled}
      rendering={stage === 'rendering'}
      onCreate={() => {
        if (busy) return;
        if (activeStep === 'cuts') {
          navigateStep('layout');
          return;
        }
        if (activeStep === 'layout') {
          navigateStep('review');
          return;
        }
        if (hasRenderedVideos && !stale) {
          navigateStep('results');
          return;
        }
        if (blocker) {
          navigateStep(blocker);
          return;
        }
        onCreate();
      }}
      backLabel={backLabel}
      onBack={() => {
        if (cutsStep && byHand && job.source_kind === 'vod') {
          setPreviewPlaying(false);
          setByHand(false);
        } else if (activeStep === 'cuts' || activeStep === 'results') onBack();
        else navigateStep(activeStep === 'layout' ? 'cuts' : 'layout');
      }}
      action={
        activeStep === 'results' && hasRender && !stale && renderedPlan && resultClip ? (
          <StreamSaveButton
            jobId={job.id}
            variant={renderedPlan.variant}
            revision={renderedPlan.updated_at}
            clipId={resultClip.clip_id}
            title={resultTitle}
            prominent
          />
        ) : undefined
      }
    />
  );

  let nonCutsInspector: ReactNode = null;
  if (activeStep === STREAM_STEP.layout) {
    nonCutsInspector = (
      <StreamLookStep
        job={job}
        plan={plan}
        banners={banners}
        songs={songs}
        busy={busy}
        onPlanChange={onPlanChange}
        cameraVariant={cameraVariant}
        onCameraVariantChange={setCameraVariant}
        renderKey={renderKey}
        onSubtitlesStale={reportSubtitlesStale}
        subtitlesVideo={selectedShort ? { id: selectedShort.id, windows: selectedShort.clips.map(clipStretch) } : null}
      />
    );
  } else if (activeStep === STREAM_STEP.review) {
    nonCutsInspector = (
      <StreamReviewStep
        plan={plan}
        shorts={shorts}
        selectedShortId={selectedShort?.id ?? null}
        musicLabel={musicLabel}
        blocker={blocker}
        rangesIssue={rangesIssue}
        canPlay={!!selectedClip}
        busy={busy}
        onNavigate={navigateStep}
        onSelectShort={selectShort}
        onPlaySelected={playSelected}
        onPlanChange={onPlanChange}
      />
    );
  } else if (!cutsStep) {
    nonCutsInspector = (
      <StreamResultsStep
        job={job}
        stage={stage}
        shorts={shorts}
        renderState={renderState}
        renderedPlan={renderedPlan}
        hasRender={hasRender}
        stale={stale}
        variantLabel={variantMeta.label}
        landscape={variantMeta.landscape}
        selectedClipId={resultClip?.clip_id}
        onSelect={setSelectedClipId}
        onPreviewOpenChange={setResultPreviewOpen}
      />
    );
  }

  const momentsView = byHand ? (
    <StreamMomentsStep
      job={job}
      plan={plan}
      moments={moments}
      shorts={shorts}
      onPlanChange={onPlanChange}
      sourceDuration={sourceDuration}
      playheadSeconds={previewSeconds}
      selectedClipId={selectedClipId}
      cardClipId={selectedClip?.id ?? null}
      plays={shownPlays}
      foundPlays={foundPlays}
      activePlayId={previewing?.play.id ?? null}
      busy={busy}
      stepper={stepsRail}
      footer={footerBar}
      player={monitor}
      timeline={timeline}
      onWatchPlay={watchPlay}
      onPlayMoment={playMoment}
      onPlayAll={playAllMoments}
      onPlaySelected={playSelected}
      onTogglePlay={togglePlay}
      onPlaysFound={setFoundPlays}
    />
  ) : (
    <StreamPickStep
      job={job}
      plan={plan}
      moments={moments}
      stepper={stepsRail}
      sourceDuration={sourceDuration}
      busy={busy}
      error={error}
      onPlanChange={onPlanChange}
      onContinue={() => navigateStep('layout')}
      onAdjust={() => setByHand(true)}
      onBack={onBack}
    />
  );

  return (
    <StreamFrameSession
      key={previewReload}
      videoSrc={videoSrc}
      seek={previewSeek}
      playing={previewPlaying}
      mode={sessionMode}
      loop={cutsStep ? false : playbackLoop}
      clips={playbackClips}
      selectedClipId={sessionClipId}
      music={previewMusic}
      musicOffsets={musicOffsets}
      onPosition={setPreviewSeconds}
      onStatus={setPlaybackStatus}
      onPlayingChange={setPreviewPlaying}
      onClipChange={setPlaybackClipId}
      onMediaError={(failure) => {
        recordRendererError('stream_preview.error', new Error(`Vista previa de stream: ${failure.detail}`));
        setPreviewPlaying(false);
        setPreviewError(failure.message);
      }}
    >
      {cutsStep ? (
        momentsView
      ) : (
        <WorkspaceSplitLayout
          stepKey={activeStep}
          stepper={stepsRail}
          stage={
            <div className="flex min-w-0 flex-col gap-3">
              {activeStep === 'results' && hasRender && resultClip && renderedPlan ? (
                <StreamResultVideo
                  job={job}
                  renderedPlan={renderedPlan}
                  video={resultClip}
                  title={resultTitle}
                  posterUrl={resultPosterUrl}
                  previewDialogOpen={resultPreviewOpen}
                />
              ) : (
                <>
                  {activeStep === STREAM_STEP.layout ? (
                    <StreamFaceStage
                      face={
                        variantMeta.needsFaceCrop
                          ? { rect: faceCrop, placed: plan.face_crop_reviewed === true, disabled: busy, onChange: setFaceCrop }
                          : null
                      }
                      preview={previewProps}
                      playing={previewPlaying}
                      canPlay={canPlay}
                      previewError={previewError}
                      onTogglePlay={togglePlay}
                      onRetry={retryPreview}
                    />
                  ) : monitor}
                  {timeline}
                </>
              )}
            </div>
          }
          inspector={
            <StreamStepPanel title={panelTitle} key={activeStep}>
              {nonCutsInspector}
            </StreamStepPanel>
          }
          inspectorFooter={footerBar}
        />
      )}
    </StreamFrameSession>
  );
}
