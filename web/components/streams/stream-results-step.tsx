'use client';

import type { ReactNode } from 'react';
import { streamVariantMeta, streamsApi, type StreamEditPlan, type StreamJob, type StreamRenderState } from '@/lib/api/streams';
import type { StreamShort } from '@/lib/streams/groups';
import { formatStreamClock } from '@/lib/streams/plan';
import { StageMonitor } from '@/components/ds/stage-monitor';
import { FormatStageArtwork } from '@/components/produce/format-stage-artwork';
import { StreamRenderResults } from '@/components/streams/render-results';
import { StreamRenderStage } from '@/components/streams/render-stage';
import { VideoPoster } from '@/components/videos/video-poster';

export function StreamResultsStep({
  job,
  stage,
  shorts,
  renderState,
  renderedPlan,
  hasRender,
  stale,
  variantLabel,
  landscape,
  selectedClipId,
  onSelect,
  onPreviewOpenChange,
}: {
  job: StreamJob;
  stage: 'editing' | 'rendering' | 'rendered';
  shorts: StreamShort[];
  renderState: StreamRenderState | null;
  renderedPlan: StreamEditPlan | null;
  hasRender: boolean;
  stale: boolean;
  variantLabel: string;
  landscape: boolean;
  selectedClipId: string | undefined;
  onSelect: (clipId: string) => void;
  onPreviewOpenChange?: (open: boolean) => void;
}): ReactNode {
  if (stage === 'rendering') {
    return <StreamRenderStage shorts={shorts} renderState={renderState} variantLabel={variantLabel} landscape={landscape} />;
  }
  if (renderedPlan && hasRender) {
    return (
      <StreamRenderResults
        renderState={renderState}
        job={job}
        renderedPlan={renderedPlan}
        stale={stale}
        selectedClipId={selectedClipId}
        onSelect={onSelect}
        onPreviewOpenChange={onPreviewOpenChange}
      />
    );
  }
  return <p className="text-xs text-(--sp-ink-3)">Todavía no hay vídeos exportados.</p>;
}

export function StreamResultVideo({
  job,
  renderedPlan,
  video,
  title,
  posterUrl,
  previewDialogOpen = false,
}: {
  job: StreamJob;
  renderedPlan: StreamEditPlan;
  video: StreamRenderState['videos'][number];
  title: string;
  posterUrl?: string;
  previewDialogOpen?: boolean;
}): ReactNode {
  const { landscape } = streamVariantMeta(renderedPlan.variant);
  return (
    <StageMonitor
      aspect={landscape ? '16:9' : '9:16'}
      interactiveTilt={false}
      title={title}
      subtitle={`${formatStreamClock(video.duration_seconds ?? 0)} · ${landscape ? '1920 × 1080' : '1080 × 1920'}`}
      className="mx-auto w-full max-w-sm"
    >
      {previewDialogOpen ? (
        <VideoPoster posterUrl={posterUrl} loading="eager" fallback={<FormatStageArtwork format="stream" />} />
      ) : (
        <video
          key={`${video.clip_id}:${renderedPlan.updated_at}`}
          aria-label="Vídeo final"
          controls
          playsInline
          preload="metadata"
          src={streamsApi.videoUrl(job.id, renderedPlan.variant, video.clip_id, renderedPlan.updated_at)}
          className="size-full bg-black object-contain"
        />
      )}
    </StageMonitor>
  );
}
