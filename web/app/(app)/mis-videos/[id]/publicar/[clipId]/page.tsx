'use client';

import { use, useEffect, useState, type ReactNode } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  AlertTriangle,
  ArrowLeft,
  FolderOpen,
  History,
  Music,
  Play,
  SearchX,
  Smartphone,
} from 'lucide-react';
import { toast } from 'sonner';
import { api } from '@/lib/api';
import { loteShortVideo } from '@/lib/api/auto-shorts';
import { demoPlaybackItem } from '@/lib/api/playback';
import { OUTPUT_STATE, OUTPUT_TYPE, outputState, outputType, type OutputState } from '@/lib/clips/hub';
import { videoDisplayTitle } from '@/lib/clips/results';
import {
  ORPHAN_MATCH_SEGMENT,
  PRODUCE_FORMAT,
  PUBLISH_SHORT_QUERY,
  RESULTS_HREF,
  demoVisorEntryId,
  visorHref,
} from '@/lib/clips/routes';
import { renderVideoFile } from '@/lib/clips/video-file';
import { prettyMapName, timeAgo } from '@/lib/format';
import { enrichHookVariantsWithPublications } from '@/lib/api/publications';
import { publishSummary } from '@/lib/publish-summary';
import { useMatch } from '@/lib/studio-query/use-demos';
import { useVideoPublications } from '@/lib/studio-query/use-publications';
import { useRevealStorageFileMutation } from '@/lib/studio-query/use-storage';
import { useVideo } from '@/lib/studio-query/use-videos';
import { cn } from '@/lib/utils';
import { MapCover } from '@/components/brand/map-cover';
import { ReelCover } from '@/components/brand/reel-cover';
import { HookVariantsCompare } from '@/components/clips-hub/hook-variants-compare';
import { Badge } from '@/components/ds/badge';
import { Button, DS_FOCUS_RING } from '@/components/ds/button';
import { EmptyState } from '@/components/ds/empty-state';
import { HubLayout } from '@/components/ds/hub-layout';
import { Surface } from '@/components/ds/surface';
import { useStudioActivity } from '@/components/providers/studio-activity-provider';
import { AutoShortsList, useAutoShortsFiles } from '@/components/videos/auto-shorts-list';
import { FullDemoEvidence } from '@/components/videos/full-demo-evidence';
import { LibraryMusicDialog } from '@/components/videos/library-music-dialog';
import { PublishGuidancePanel } from '@/components/videos/publish-guidance-panel';
import { PublishSteps } from '@/components/videos/publish-steps';
import { VideoPlayerDialog } from '@/components/videos/video-player-dialog';
import { VideoPoster } from '@/components/videos/video-poster';
import { VideoVersionsDialog } from '@/components/videos/video-versions-dialog';

const STATE_BADGE: Record<OutputState, { label: string; tone: 'neutral' | 'brand' | 'success' | 'danger' }> = {
  queue: { label: 'En cola', tone: 'neutral' },
  rec: { label: 'REC', tone: 'brand' },
  render: { label: 'Edición', tone: 'brand' },
  ready: { label: 'Listo', tone: 'success' },
  failed: { label: 'Falló', tone: 'danger' },
};

type PublishPageProps = {
  params: Promise<{ id: string; clipId: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

export default function PublishPage({ params, searchParams }: PublishPageProps): ReactNode {
  const { id, clipId } = use(params);
  const requestedShort = use(searchParams)[PUBLISH_SHORT_QUERY];
  const short = typeof requestedShort === 'string' ? requestedShort : null;
  const router = useRouter();
  const orphan = id === ORPHAN_MATCH_SEGMENT;

  const videoQuery = useVideo(clipId);
  const matchQuery = useMatch(orphan ? null : id);
  const publicationsQuery = useVideoPublications(
    { jobId: videoQuery.data?.jobId },
    { enabled: videoQuery.data?.jobId !== undefined },
  );
  const activity = useStudioActivity();
  const revealMutation = useRevealStorageFileMutation();

  const [musicOpen, setMusicOpen] = useState(false);
  const [versionsOpen, setVersionsOpen] = useState(false);
  const [playerOpen, setPlayerOpen] = useState(false);
  const [returnFocus, setReturnFocus] = useState<HTMLElement | null>(null);

  const [mounted, setMounted] = useState(false);
  useEffect(() => {
    setMounted(true);
  }, []);

  const video = videoQuery.data ?? null;
  const match = matchQuery.data ?? null;
  const loteView = useAutoShortsFiles(video);
  const hookVariantsWithStats = video
    ? enrichHookVariantsWithPublications({ video, publications: publicationsQuery.data ?? [] })
    : [];

  if (!mounted || videoQuery.isLoading) {
    return <LoadingState />;
  }

  if (video === null) {
    const loadFailed = videoQuery.isError;
    return (
      <EmptyState
        icon={loadFailed ? <AlertTriangle aria-hidden /> : <SearchX aria-hidden />}
        title={loadFailed ? 'No se pudo cargar el vídeo' : 'Vídeo no encontrado'}
        description={
          loadFailed
            ? 'El servicio local no respondió. Reintenta o vuelve a Mis vídeos.'
            : 'Este vídeo ya no está en este PC. Puede que se haya borrado.'
        }
        action={
          <Button type="button" variant="primary" onClick={() => router.push(RESULTS_HREF)}>
            Volver a Mis vídeos
          </Button>
        }
        secondaryAction={
          loadFailed ? (
            <Button type="button" variant="secondary" onClick={() => void videoQuery.refetch()}>
              Reintentar
            </Button>
          ) : undefined
        }
      />
    );
  }

  const type = outputType(video);
  const state = outputState(video.status);
  const ready = state === OUTPUT_STATE.ready;
  const isShort = type === OUTPUT_TYPE.short;
  const canAddMusic = ready && isShort && !video.recovered;
  const canVersions =
    video.jobId !== undefined && video.variant !== undefined && video.recovered !== true;
  const map = video.map || match?.map || '';
  const score = (video.score || match?.score || '').trim();
  const player = video.targetName ?? match?.player ?? '';
  const title = videoDisplayTitle({ title: video.title, map }, player);
  const dims = isShort ? '1080×1920' : '1920×1080';
  const mapName = map === '' ? '' : prettyMapName(map);
  const meta = [`${dims} · 60 fps`, mapName, score, timeAgo(video.createdAt)].filter((part) => part !== '').join(' · ');
  const shown = loteShortVideo(video, { short, files: loteView.status === 'ready' ? loteView.files : null });
  const playback = demoPlaybackItem(shown);
  const knownMap = mapName !== '' && map !== 'Unknown';
  const posterFallback = knownMap ? <MapCover map={map} /> : <ReelCover seed={video.id} label={mapName} />;

  const revealFolder = async (): Promise<void> => {
    if (playback === null) return;
    try {
      const files = await api.listStorageFiles();
      const file = renderVideoFile(files.videos, playback);
      if (file === undefined) {
        toast.error('No se encontró el MP4 en este PC.');
        return;
      }
      await revealMutation.mutateAsync(file.path);
    } catch {
      toast.error('No se pudo abrir la carpeta del vídeo.');
    }
  };

  const visorTarget =
    ready && isShort
      ? visorHref(demoVisorEntryId(video.id, short))
      : null;

  return (
    <HubLayout
      title={title}
      description={publishSummary(video, { map, player, score })}
      meta={
        ready ? undefined : (
          <Badge tone={STATE_BADGE[state].tone} dot pulse={state === OUTPUT_STATE.rec}>
            {STATE_BADGE[state].label}
          </Badge>
        )
      }
      actions={
        <div className="flex flex-wrap items-center gap-2">
          {visorTarget ? (
            <Button asChild variant="secondary">
              <Link href={visorTarget}>
                <Smartphone aria-hidden />
                Ver en el Visor
              </Link>
            </Button>
          ) : null}
          <Button asChild variant="ghost">
            <Link href={RESULTS_HREF}>
              <ArrowLeft aria-hidden />
              Mis vídeos
            </Link>
          </Button>
        </div>
      }
      aside={
        <div className="flex flex-col gap-4">
          <Surface level="z2" className="p-3.5" aria-label="Vídeo">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-start">
              {playback ? (
                <button
                  type="button"
                  aria-label={`Reproducir ${title}`}
                  onClick={(event) => {
                    setReturnFocus(event.currentTarget);
                    setPlayerOpen(true);
                  }}
                  className={cn(
                    'group/poster relative block shrink-0 overflow-hidden rounded-[var(--sp-radius-control)] border border-(--sp-hairline) bg-(--sp-canvas)',
                    isShort ? 'mx-auto aspect-[9/16] w-28 sm:mx-0' : 'aspect-video w-full sm:w-44',
                    DS_FOCUS_RING,
                  )}
                >
                  <VideoPoster posterUrl={shown.thumbnailUrl} loading="eager" fallback={posterFallback} />
                  <span aria-hidden className="absolute inset-0 flex items-center justify-center bg-black/35 transition-colors group-hover/poster:bg-black/50">
                    <span className="inline-flex items-center gap-1.5 rounded-[var(--sp-radius-control)] border border-(--sp-hairline-strong) bg-(--sp-surface-elevated)/90 px-2.5 py-1 text-xs font-medium text-(--sp-ink-1)">
                      <Play className="size-3.5" /> Reproducir
                    </span>
                  </span>
                </button>
              ) : (
                <div
                  className={cn(
                    'shrink-0 overflow-hidden rounded-[var(--sp-radius-control)] border border-(--sp-hairline) bg-(--sp-canvas)',
                    isShort ? 'mx-auto aspect-[9/16] w-28 sm:mx-0' : 'aspect-video w-full sm:w-44',
                  )}
                >
                  <VideoPoster posterUrl={shown.thumbnailUrl} loading="eager" fallback={posterFallback} />
                </div>
              )}

              <div className="flex min-w-0 flex-1 flex-col items-start gap-2">
                <p className="font-mono text-xs text-(--sp-ink-3) tabular-nums">{meta}</p>
                <div className="flex flex-wrap gap-1.5">
                  {canAddMusic ? (
                    <Button type="button" variant="secondary" size="sm" onClick={() => setMusicOpen(true)}>
                      <Music aria-hidden />
                      {video.songId ? 'Cambiar música' : 'Añadir música'}
                    </Button>
                  ) : null}
                  {canVersions ? (
                    <Button type="button" variant="secondary" size="sm" onClick={() => setVersionsOpen(true)}>
                      <History aria-hidden />
                      Versiones
                    </Button>
                  ) : null}
                  {playback !== null && video.jobId !== undefined ? (
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      loading={revealMutation.isPending}
                      onClick={() => void revealFolder()}
                    >
                      <FolderOpen aria-hidden />
                      Abrir carpeta
                    </Button>
                  ) : null}
                </div>
              </div>
            </div>
          </Surface>

          <AutoShortsList video={video} view={loteView} />
          {hookVariantsWithStats.length >= 2 ? (
            <HookVariantsCompare variants={hookVariantsWithStats} title={title} />
          ) : null}
          <PublishGuidancePanel format={isShort ? '9:16' : '16:9'} />
        </div>
      }
    >
      <div className="flex flex-col gap-4">
        <PublishSteps video={video} file={shown} short={short} onCoverSelected={() => void videoQuery.refetch()} />
        <FullDemoEvidence video={video} />
      </div>

      {canAddMusic ? (
        <LibraryMusicDialog
          open={musicOpen}
          video={video}
          onOpenChange={setMusicOpen}
          onApplied={() => {
            void activity.refresh();
            void videoQuery.refetch();
          }}
        />
      ) : null}
      {canVersions && video.jobId && video.variant ? (
        <VideoVersionsDialog
          open={versionsOpen}
          onOpenChange={setVersionsOpen}
          title={title}
          jobId={video.jobId}
          variant={video.variant}
          format={isShort ? PRODUCE_FORMAT.short : PRODUCE_FORMAT.full}
        />
      ) : null}
      {playback ? (
        <VideoPlayerDialog
          items={[playback]}
          activeId={playback.id}
          open={playerOpen}
          onOpenChange={setPlayerOpen}
          returnFocus={returnFocus}
        />
      ) : null}
    </HubLayout>
  );
}

function LoadingState(): ReactNode {
  return (
    <div className="flex flex-col gap-6" role="status" aria-label="Cargando el vídeo">
      <div className="flex flex-col gap-2">
        <div className="h-7 w-72 max-w-full animate-pulse rounded-[var(--sp-radius-control)] bg-(--sp-surface-card)" />
        <div className="h-4 w-96 max-w-full animate-pulse rounded-[var(--sp-radius-control)] bg-(--sp-surface-card)" />
      </div>
      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_360px]">
        <div className="h-[34rem] w-full animate-pulse rounded-[var(--sp-radius-card)] bg-(--sp-surface-card)" />
        <div className="h-64 w-full animate-pulse rounded-[var(--sp-radius-card)] bg-(--sp-surface-card)" />
      </div>
    </div>
  );
}
