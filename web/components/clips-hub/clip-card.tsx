'use client';

import { useState, type ReactNode } from 'react';
import Link from 'next/link';
import {
  Download,
  Ellipsis,
  FileJson,
  FolderOpen,
  GitCompareArrows,
  History,
  ImageDown,
  Images,
  Music,
  Pencil,
  Play,
  RectangleHorizontal,
  RotateCcw,
  Smartphone,
  Trash2,
  UploadCloud,
} from 'lucide-react';
import { DropdownMenu as DropdownMenuPrimitive } from 'radix-ui';
import { toast } from 'sonner';
import { api } from '@/lib/api';
import { isLote } from '@/lib/api/auto-shorts';
import { prettifyMap } from '@/lib/api/map';
import { PLAYBACK_REVIEW, demoPlaybackItem, type MediaPlaybackItem } from '@/lib/api/playback';
import {
  enrichHookVariantsWithPublications,
  findMatchingPublication,
  publicationTargetForVideo,
  type VideoPublication,
} from '@/lib/api/publications';
import { changeNotice } from '@/lib/clips/change-notice';
import { CLIP_SIZE, OUTPUT_TYPE, type ClipSize, type HubModel } from '@/lib/clips/hub';
import { createAgain, videoDisplayTitle, videoKind, type VideoKind } from '@/lib/clips/results';
import { ORPHAN_MATCH_SEGMENT, PRODUCE_FORMAT, editVideoHref, publishHref } from '@/lib/clips/routes';
import { renderVideoFile } from '@/lib/clips/video-file';
import { DEMO_TIMES_LABEL, demoTimesUrl } from '@/lib/clips/demo-times';
import { deleteErrorMessage } from '@/lib/delete-error';
import { timeAgo } from '@/lib/format';
import { horizontalHref } from '@/lib/produce/long-video-kind';
import {
  PUBLISH_PREP_HINT,
  PUBLISH_PREP_LABEL,
  downloadPublishThumbnail,
  publishThumbnailFileName,
} from '@/lib/publish-actions';
import { useDeleteStreamVideoMutation } from '@/lib/studio-query/use-streams';
import { useRevealStorageFileMutation } from '@/lib/studio-query/use-storage';
import { useDeleteVideoMutation, useRetryVideoMutation } from '@/lib/studio-query/use-videos';
import { cn } from '@/lib/utils';
import { MapCover } from '@/components/brand/map-cover';
import { ReelCover } from '@/components/brand/reel-cover';
import { downloadMP4, downloadVideoMP4 } from '@/components/clips-hub/output-item';
import { LotePublishedBadge, PublicationSummaryRow } from '@/components/clips-hub/publication-badge';
import { HookVariantsCompare } from '@/components/clips-hub/hook-variants-compare';
import { Badge } from '@/components/ds/badge';
import { Button, DS_FOCUS_RING } from '@/components/ds/button';
import { ConfirmDialog } from '@/components/ds/confirm-dialog';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ds/dialog';
import { VideoPoster } from '@/components/videos/video-poster';
import { MediaCard } from '@/components/ds/media-card';
import { Surface } from '@/components/ds/surface';
import { LibraryMusicDialog } from '@/components/videos/library-music-dialog';
import { ThumbnailPickerDialog } from '@/components/videos/thumbnail-picker';
import { DemoTimesDialog, exportDemoTimes } from '@/components/videos/demo-times-dialog';
import { VideoVersionsDialog } from '@/components/videos/video-versions-dialog';

type HubClip = HubModel['clips'][number];

export type ClipsViewMode = 'grid' | 'list';

const KIND_LABEL: Record<VideoKind, string> = {
  short: 'Short',
  full: 'Demo completa',
  summary: 'Resumen',
  stream: 'Clip de stream',
};

const MENU_CONTENT_CLASS =
  'z-50 min-w-48 overflow-hidden rounded-[var(--sp-radius-modal)] border border-(--sp-hairline-strong) bg-(--sp-surface-elevated) p-1 text-(--sp-ink-1) shadow-(--sp-rim-light)';

const MENU_ITEM_CLASS = cn(
  'relative flex cursor-pointer items-center gap-2 rounded-[var(--sp-radius-control)] px-2.5 py-1.5 text-[13px] text-(--sp-ink-1) select-none outline-none',
  'transition-colors hover:bg-white/10 focus:bg-white/10 data-[disabled]:pointer-events-none data-[disabled]:opacity-45',
  '[&_svg]:size-4 [&_svg]:shrink-0 [&_svg]:text-(--sp-ink-2)',
);

function durationLabel(seconds: number): string {
  const total = Math.max(0, Math.round(seconds));
  const minutes = Math.floor(total / 60);
  return `${minutes}:${String(total % 60).padStart(2, '0')}`;
}

function hookBadgeLabel(video: HubClip['video']): string | null {
  if ((video.hookVariants?.length ?? 0) >= 2) return `${video.hookVariants?.length} ganchos A/B`;
  if (video.editConfig?.hook === 'best_kill') return 'Mejor kill';
  return null;
}

export type ClipCardProps = {
  clip: HubClip;
  size: ClipSize;
  viewMode?: ClipsViewMode;
  publications?: readonly VideoPublication[];
  youtubeConnected?: boolean;
  onChange: () => void;
  onPlay: (item: MediaPlaybackItem, button: HTMLElement) => void;
  onOpenVisor: (() => void) | null;
};

export function ClipCard({
  clip,
  size,
  viewMode = 'grid',
  publications = [],
  youtubeConnected = false,
  onChange,
  onPlay,
  onOpenVisor,
}: ClipCardProps): ReactNode {
  const { video } = clip;
  const kind = videoKind(video);
  const isShort = clip.type === OUTPUT_TYPE.short;
  const matchId = clip.match?.id ?? null;
  const playback = demoPlaybackItem(video);
  const canChangeMusic = isShort && video.recovered !== true;
  const iconOnly = size === CLIP_SIZE.s && viewMode === 'grid';
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [musicOpen, setMusicOpen] = useState(false);
  const [versionsOpen, setVersionsOpen] = useState(false);
  const [thumbPickerOpen, setThumbPickerOpen] = useState(false);
  const [compareOpen, setCompareOpen] = useState(false);
  const [timesOpen, setTimesOpen] = useState(false);

  const deleteMutation = useDeleteVideoMutation();
  const retryMutation = useRetryVideoMutation();
  const revealMutation = useRevealStorageFileMutation();

  const produceFormat = isShort ? PRODUCE_FORMAT.short : PRODUCE_FORMAT.full;
  const editTarget =
    matchId !== null && video.variant !== undefined && video.recovered !== true
      ? { jobId: matchId, variant: video.variant }
      : null;
  const horizontalFrom =
    video.editConfig?.format === 'short-9x16' &&
    video.editConfig.deathReel !== true &&
    video.editConfig.separateShorts !== true;
  const player = clip.match?.player ?? video.targetName;
  const title = videoDisplayTitle(video, player);
  const canReveal = playback !== null && video.jobId !== undefined && video.cinematic !== true;
  const timesUrl = demoTimesUrl(video);
  const notice = changeNotice(video);
  const pubTarget = publicationTargetForVideo({ video });
  const loteBatch = isLote(video);
  const severalVideos = loteBatch || (video.hookVariants?.length ?? 0) >= 2;
  const lotePublications = loteBatch
    ? publications.filter(
        (pub) =>
          pub.jobId === pubTarget.jobId &&
          pub.variant === pubTarget.variant &&
          (pub.revision === pubTarget.revision || pubTarget.revision === '' || pub.revision === ''),
      )
    : [];
  const publication = loteBatch ? null : findMatchingPublication(publications, pubTarget);
  const isPublished = publication?.status === 'published' && publication.url !== '';
  const lotePublishedCount = lotePublications.filter((pub) => pub.status === 'published' && pub.url !== '').length;
  const hookBadge = hookBadgeLabel(video);
  const hookVariantsWithStats = enrichHookVariantsWithPublications({ video, publications });
  const fallback = <MapCover map={video.map} />;
  const kindLabel = video.cinematic ? 'Cinemática' : KIND_LABEL[kind];
  const metaText = [prettifyMap(video.map), player, timeAgo(video.createdAt)].filter(Boolean).join(' · ');

  const revealFile = async (): Promise<void> => {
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

  const handleRetry = (): void => {
    void retryMutation
      .mutateAsync(video.id)
      .then(() => onChange())
      .catch(() => toast.error('No se pudo reintentar', { description: video.title }));
  };

  const handleDelete = async (): Promise<void> => {
    try {
      await deleteMutation.mutateAsync(video.id);
      toast('Vídeo borrado.');
      onChange();
    } catch (err) {
      toast.error(deleteErrorMessage(err));
    }
  };

  const playAction = (button: HTMLElement): void => {
    if (playback !== null) onPlay(playback, button);
  };

  const thumbnailDownloadUrl = playback?.thumbnailDownloadUrl;
  const coverTarget =
    playback !== null && video.jobId !== undefined
      ? {
          jobId: playback.jobId,
          variant: playback.variant,
          name: playback.artifactName.replace(/\.mp4$/, ''),
          revision: video.artifactRevision,
        }
      : null;

  const moreMenu = (
    <DropdownMenuPrimitive.Root>
      <DropdownMenuPrimitive.Trigger asChild>
        <Button type="button" size="icon-sm" variant="ghost" className="ml-auto" aria-label={`Más acciones de ${title}`}>
          <Ellipsis aria-hidden />
        </Button>
      </DropdownMenuPrimitive.Trigger>
      <DropdownMenuPrimitive.Portal>
        <DropdownMenuPrimitive.Content align="end" sideOffset={6} className={MENU_CONTENT_CLASS}>
          {thumbnailDownloadUrl ? (
            <DropdownMenuPrimitive.Item
              className={MENU_ITEM_CLASS}
              onSelect={() => {
                downloadPublishThumbnail({ url: thumbnailDownloadUrl, title });
                toast('Descargando miniatura', { description: `${publishThumbnailFileName(title)} (1280×720)` });
              }}
            >
              <ImageDown aria-hidden />
              Descargar miniatura
            </DropdownMenuPrimitive.Item>
          ) : null}
          {coverTarget ? (
            <DropdownMenuPrimitive.Item className={MENU_ITEM_CLASS} onSelect={() => setThumbPickerOpen(true)}>
              <Images aria-hidden />
              Elegir miniatura
            </DropdownMenuPrimitive.Item>
          ) : null}
          {playback === null || !canReveal ? null : (
            <DropdownMenuPrimitive.Item className={MENU_ITEM_CLASS} onSelect={() => void revealFile()}>
              <FolderOpen aria-hidden />
              Abrir carpeta
            </DropdownMenuPrimitive.Item>
          )}
          {canChangeMusic ? (
            <DropdownMenuPrimitive.Item className={MENU_ITEM_CLASS} onSelect={() => setMusicOpen(true)}>
              <Music aria-hidden />
              {video.songId ? 'Cambiar música' : 'Añadir música'}
            </DropdownMenuPrimitive.Item>
          ) : null}
          {timesUrl === null ? null : (
            <DropdownMenuPrimitive.Item
              className={MENU_ITEM_CLASS}
              onSelect={() => {
                if (severalVideos) setTimesOpen(true);
                else exportDemoTimes(timesUrl, title);
              }}
            >
              <FileJson aria-hidden />
              {DEMO_TIMES_LABEL}
            </DropdownMenuPrimitive.Item>
          )}
          {editTarget ? (
            <>
              <DropdownMenuPrimitive.Item asChild className={MENU_ITEM_CLASS}>
                <Link href={editVideoHref({ matchId: editTarget.jobId, format: produceFormat, variant: editTarget.variant })}>
                  <Pencil aria-hidden />
                  Editar
                </Link>
              </DropdownMenuPrimitive.Item>
              <DropdownMenuPrimitive.Item className={MENU_ITEM_CLASS} onSelect={() => setVersionsOpen(true)}>
                <History aria-hidden />
                Versiones
              </DropdownMenuPrimitive.Item>
              {horizontalFrom ? (
                <DropdownMenuPrimitive.Item asChild className={MENU_ITEM_CLASS}>
                  <Link href={horizontalHref({ jobId: editTarget.jobId, variant: editTarget.variant })}>
                    <RectangleHorizontal aria-hidden />
                    Crear horizontal
                  </Link>
                </DropdownMenuPrimitive.Item>
              ) : null}
            </>
          ) : null}
          {matchId === null ? null : (
            <DropdownMenuPrimitive.Item asChild className={MENU_ITEM_CLASS}>
              <Link href={createAgain(video, matchId, produceFormat).href}>{createAgain(video, matchId, produceFormat).label}</Link>
            </DropdownMenuPrimitive.Item>
          )}
          {canReveal || canChangeMusic || editTarget !== null || matchId !== null ? (
            <DropdownMenuPrimitive.Separator className="my-1 h-px bg-(--sp-hairline)" />
          ) : null}
          <DropdownMenuPrimitive.Item
            className={cn(MENU_ITEM_CLASS, 'text-(--sp-danger) [&_svg]:text-(--sp-danger)')}
            onSelect={() => setDeleteOpen(true)}
          >
            <Trash2 aria-hidden />
            Borrar
          </DropdownMenuPrimitive.Item>
        </DropdownMenuPrimitive.Content>
      </DropdownMenuPrimitive.Portal>
    </DropdownMenuPrimitive.Root>
  );

  const footerControls = (
    <div className="flex w-full flex-wrap items-center gap-1.5">
      {video.publishable === false ? null : (
        <Button asChild size={iconOnly ? 'icon-sm' : 'sm'} variant="secondary">
          <Link
            href={publishHref(matchId ?? ORPHAN_MATCH_SEGMENT, video.id)}
            aria-label={iconOnly ? PUBLISH_PREP_LABEL : undefined}
            title={PUBLISH_PREP_HINT}
          >
            <UploadCloud aria-hidden />
            {iconOnly ? null : PUBLISH_PREP_LABEL}
          </Link>
        </Button>
      )}
      <Button
        type="button"
        size={iconOnly ? 'icon-sm' : 'sm'}
        variant="ghost"
        disabled={video.downloadUrl === undefined}
        aria-label={iconOnly ? 'Descargar MP4' : undefined}
        title={iconOnly ? 'Descargar MP4' : undefined}
        onClick={() => downloadVideoMP4(video)}
      >
        <Download aria-hidden />
        {iconOnly ? null : 'MP4'}
      </Button>
      {onOpenVisor !== null ? (
        <Button
          type="button"
          size="icon-sm"
          variant="ghost"
          aria-label={`Ver ${title} como en el móvil`}
          title="Ver como en el móvil"
          onClick={onOpenVisor}
        >
          <Smartphone aria-hidden />
        </Button>
      ) : null}
      {(video.hookVariants?.length ?? 0) >= 2 ? (
        <Button
          type="button"
          size={iconOnly ? 'icon-sm' : 'sm'}
          variant="secondary"
          aria-label={iconOnly ? 'Comparar ganchos' : undefined}
          title="Comparar variantes de gancho"
          onClick={() => setCompareOpen(true)}
        >
          <GitCompareArrows aria-hidden />
          {iconOnly ? null : 'Comparar'}
        </Button>
      ) : null}
      {moreMenu}
    </div>
  );

  const dialogs = (
    <>
      <ConfirmDialog
        open={deleteOpen}
        onOpenChange={setDeleteOpen}
        title="¿Borrar este vídeo?"
        description={
          <span className="break-words">
            <span className="font-medium text-(--sp-ink-1)">{title}</span> y su MP4 se borrarán de este PC. No se puede deshacer.
          </span>
        }
        confirmLabel="Borrar vídeo"
        pendingLabel="Borrando…"
        onConfirm={handleDelete}
      />
      {severalVideos ? (
        <DemoTimesDialog open={timesOpen} onOpenChange={setTimesOpen} video={video} title={title} />
      ) : null}
      {canChangeMusic ? (
        <LibraryMusicDialog open={musicOpen} video={video} onOpenChange={setMusicOpen} onApplied={onChange} />
      ) : null}
      {editTarget ? (
        <VideoVersionsDialog
          open={versionsOpen}
          onOpenChange={setVersionsOpen}
          title={title}
          jobId={editTarget.jobId}
          variant={editTarget.variant}
          format={produceFormat}
        />
      ) : null}
      {coverTarget && playback ? (
        <ThumbnailPickerDialog
          open={thumbPickerOpen}
          onOpenChange={setThumbPickerOpen}
          target={coverTarget}
          title={title}
          format={playback.format}
          thumbnailDownloadUrl={thumbnailDownloadUrl}
          onSelected={onChange}
        />
      ) : null}
      {video.hookVariants && video.hookVariants.length >= 2 ? (
        <Dialog open={compareOpen} onOpenChange={setCompareOpen}>
          <DialogContent className="max-h-[85dvh] overflow-y-auto sm:max-w-4xl">
            <DialogHeader>
              <DialogTitle>Comparar variantes de gancho</DialogTitle>
              <DialogDescription>
                {title} · {video.hookVariants.length} variantes generadas sobre la misma captura.
              </DialogDescription>
            </DialogHeader>
            <HookVariantsCompare variants={hookVariantsWithStats} title={title} warnings={video.warnings} compact />
          </DialogContent>
        </Dialog>
      ) : null}
    </>
  );

  if (viewMode === 'list') {
    return (
      <>
        <Surface level="z2" interactive className="flex flex-wrap items-center gap-3.5 px-3.5 py-3">
          <button
            type="button"
            disabled={playback === null}
            aria-label={playback === null ? title : `Reproducir ${title}`}
            onClick={(event) => playAction(event.currentTarget)}
            className={cn(
              'relative shrink-0 overflow-hidden rounded-[var(--sp-radius-control)] border border-(--sp-hairline) bg-(--sp-canvas)',
              isShort ? 'h-16 w-9' : 'h-14 w-24',
              DS_FOCUS_RING,
            )}
          >
            <VideoPoster posterUrl={video.thumbnailUrl} videoUrl={playback?.playbackUrl} fallback={fallback} />
          </button>

          <div className="flex min-w-[12rem] flex-1 flex-col gap-1">
            <div className="flex flex-wrap items-center gap-2">
              <span className="truncate text-[14px] font-semibold text-(--sp-ink-1)">{title}</span>
              <Badge tone="neutral">{kindLabel}</Badge>
              {hookBadge ? <Badge tone="brand">{hookBadge}</Badge> : null}
              {notice ? <Badge tone="warning">Pendiente</Badge> : null}
              {!notice && isPublished ? <Badge tone="success" dot>Publicado</Badge> : null}
              {!notice && lotePublishedCount > 0 ? <LotePublishedBadge publications={lotePublications} /> : null}
            </div>
            <span className="truncate text-xs text-(--sp-ink-2)">{metaText}</span>
            {publication && isPublished ? (
              <PublicationSummaryRow publication={publication} youtubeConnected={youtubeConnected} />
            ) : null}
            {notice ? (
              <div className="mt-1 flex flex-wrap items-center gap-2">
                <span className="text-xs text-(--sp-warning)">{notice.message}</span>
                {notice.retryCanHelp ? (
                  <Button
                    type="button"
                    size="sm"
                    variant="secondary"
                    loading={retryMutation.isPending}
                    onClick={handleRetry}
                  >
                    <RotateCcw aria-hidden />
                    Reintentar
                  </Button>
                ) : null}
              </div>
            ) : null}
          </div>

          <div className="flex shrink-0 items-center gap-1.5">
            {playback !== null ? (
              <Button
                type="button"
                size="sm"
                variant="secondary"
                onClick={(event) => playAction(event.currentTarget)}
              >
                <Play aria-hidden />
                Reproducir
              </Button>
            ) : null}
            {footerControls}
          </div>
        </Surface>
        {dialogs}
      </>
    );
  }

  let cardStatus: ReactNode;
  if (notice) {
    cardStatus = <Badge tone="warning">Pendiente</Badge>;
  } else if (isPublished) {
    cardStatus = <Badge tone="success" dot>Publicado</Badge>;
  } else if (lotePublishedCount > 0) {
    cardStatus = <LotePublishedBadge publications={lotePublications} />;
  }

  return (
    <>
      <MediaCard
        title={title}
        subtitle={
          notice ? (
            <span className="text-(--sp-warning)">{notice.message}</span>
          ) : (
            <div className="flex flex-col gap-1">
              <span className="truncate">{metaText}</span>
              {publication && isPublished ? (
                <PublicationSummaryRow publication={publication} youtubeConnected={youtubeConnected} compact />
              ) : null}
            </div>
          )
        }
        posterUrl={video.thumbnailUrl}
        videoUrl={playback?.playbackUrl}
        posterAlt={title}
        fallback={fallback}
        aspect={isShort ? '9:16' : '16:9'}
        badge={hookBadge ? <Badge tone="brand">{hookBadge}</Badge> : <Badge tone="neutral">{kindLabel}</Badge>}
        status={cardStatus}
        actions={
          playback !== null || onOpenVisor !== null ? (
            <div className="flex items-center gap-2">
              {playback !== null ? (
                <Button
                  type="button"
                  size="sm"
                  variant="primary"
                  onClick={(event) => playAction(event.currentTarget)}
                >
                  <Play aria-hidden />
                  Reproducir
                </Button>
              ) : null}
              {notice?.retryCanHelp ? (
                <Button
                  type="button"
                  size="sm"
                  variant="secondary"
                  loading={retryMutation.isPending}
                  onClick={handleRetry}
                >
                  <RotateCcw aria-hidden />
                  Reintentar
                </Button>
              ) : null}
            </div>
          ) : undefined
        }
        footer={footerControls}
      />
      {dialogs}
    </>
  );
}

export type StreamClipCardProps = {
  item: MediaPlaybackItem;
  size: ClipSize;
  viewMode?: ClipsViewMode;
  publications?: readonly VideoPublication[];
  youtubeConnected?: boolean;
  onChange: () => void;
  onPlay: (button: HTMLElement) => void;
  onOpenVisor: (() => void) | null;
};

export function StreamClipCard({
  item,
  size,
  viewMode = 'grid',
  publications = [],
  youtubeConnected = false,
  onChange,
  onPlay,
  onOpenVisor,
}: StreamClipCardProps): ReactNode {
  const warning = item.review === PLAYBACK_REVIEW.stale;
  const isShort = item.format === '9:16';
  const iconOnly = size === CLIP_SIZE.s && viewMode === 'grid';
  const [deleteOpen, setDeleteOpen] = useState(false);
  const deleteStreamMutation = useDeleteStreamVideoMutation();
  const clipId = item.artifactName.replace(/\.mp4$/, '');
  const publication = findMatchingPublication(publications, {
    jobId: item.jobId,
    variant: item.variant,
    revision: item.revision,
    segmentId: clipId,
  });
  const isPublished = publication?.status === 'published' && publication.url !== '';

  const handleDelete = async (): Promise<void> => {
    try {
      await deleteStreamMutation.mutateAsync({ jobId: item.jobId, variant: item.variant, clipId });
      toast('Vídeo borrado.');
      onChange();
    } catch (err) {
      toast.error(deleteErrorMessage(err));
    }
  };

  const footerControls = (
    <div className="flex w-full flex-wrap items-center gap-1.5">
      <Button
        type="button"
        size={iconOnly ? 'icon-sm' : 'sm'}
        variant="secondary"
        aria-label={iconOnly ? `Reproducir ${item.title}` : undefined}
        title={iconOnly ? 'Reproducir' : undefined}
        onClick={(event) => onPlay(event.currentTarget)}
      >
        <Play aria-hidden />
        {iconOnly ? null : 'Reproducir'}
      </Button>
      <Button
        type="button"
        size={iconOnly ? 'icon-sm' : 'sm'}
        variant="ghost"
        aria-label={iconOnly ? 'Descargar MP4' : undefined}
        title={iconOnly ? 'Descargar MP4' : undefined}
        onClick={() => downloadMP4(item.playbackUrl, item.title)}
      >
        <Download aria-hidden />
        {iconOnly ? null : 'MP4'}
      </Button>
      {onOpenVisor !== null ? (
        <Button
          type="button"
          size="icon-sm"
          variant="ghost"
          aria-label={`Ver ${item.title} como en el móvil`}
          title="Ver como en el móvil"
          onClick={onOpenVisor}
        >
          <Smartphone aria-hidden />
        </Button>
      ) : null}
      <DropdownMenuPrimitive.Root>
        <DropdownMenuPrimitive.Trigger asChild>
          <Button type="button" size="icon-sm" variant="ghost" className="ml-auto" aria-label={`Más acciones de ${item.title}`}>
            <Ellipsis aria-hidden />
          </Button>
        </DropdownMenuPrimitive.Trigger>
        <DropdownMenuPrimitive.Portal>
          <DropdownMenuPrimitive.Content align="end" sideOffset={6} className={MENU_CONTENT_CLASS}>
            <DropdownMenuPrimitive.Item asChild className={MENU_ITEM_CLASS}>
              <Link href={`/streams/${item.jobId}`}>
                <FolderOpen aria-hidden />
                Abrir proyecto
              </Link>
            </DropdownMenuPrimitive.Item>
            <DropdownMenuPrimitive.Separator className="my-1 h-px bg-(--sp-hairline)" />
            <DropdownMenuPrimitive.Item
              className={cn(MENU_ITEM_CLASS, 'text-(--sp-danger) [&_svg]:text-(--sp-danger)')}
              onSelect={() => setDeleteOpen(true)}
            >
              <Trash2 aria-hidden />
              Borrar
            </DropdownMenuPrimitive.Item>
          </DropdownMenuPrimitive.Content>
        </DropdownMenuPrimitive.Portal>
      </DropdownMenuPrimitive.Root>
    </div>
  );

  const deleteDialog = (
    <ConfirmDialog
      open={deleteOpen}
      onOpenChange={setDeleteOpen}
      title="¿Borrar este vídeo?"
      description={
        <span className="break-words">
          <span className="font-medium text-(--sp-ink-1)">{item.title}</span> y su MP4 se borrarán de este PC. No se puede deshacer.
        </span>
      }
      confirmLabel="Borrar vídeo"
      pendingLabel="Borrando…"
      onConfirm={handleDelete}
    />
  );

  if (viewMode === 'list') {
    return (
      <>
        <Surface
          level="z2"
          interactive
          className={cn(
            'flex flex-wrap items-center gap-3.5 px-3.5 py-3',
            warning && 'border-(--sp-warning)/45',
          )}
        >
          <button
            type="button"
            aria-label={`Reproducir ${item.title}`}
            onClick={(event) => onPlay(event.currentTarget)}
            className={cn(
              'relative shrink-0 overflow-hidden rounded-[var(--sp-radius-control)] border border-(--sp-hairline) bg-(--sp-canvas)',
              isShort ? 'h-16 w-9' : 'h-14 w-24',
              DS_FOCUS_RING,
            )}
          >
            {item.posterUrl ? (
              <img
                src={item.posterUrl}
                alt=""
                loading="lazy"
                decoding="async"
                className="size-full object-cover"
              />
            ) : (
              <ReelCover seed={item.id} plain />
            )}
          </button>

          <div className="flex min-w-[12rem] flex-1 flex-col gap-1">
            <div className="flex flex-wrap items-center gap-2">
              <span className="truncate text-[14px] font-semibold text-(--sp-ink-1)">{item.title}</span>
              <Badge tone="neutral">{KIND_LABEL.stream}</Badge>
              {warning ? <Badge tone="warning">Desactualizado</Badge> : null}
              {!warning && isPublished ? <Badge tone="success" dot>Publicado</Badge> : null}
            </div>
            <span className="truncate text-xs text-(--sp-ink-2)">
              {isShort ? 'Short vertical' : 'Vídeo horizontal'}
              {item.durationSeconds !== undefined ? ` · ${durationLabel(item.durationSeconds)}` : ''}
            </span>
            {publication && isPublished ? (
              <PublicationSummaryRow publication={publication} youtubeConnected={youtubeConnected} />
            ) : null}
          </div>

          <div className="flex shrink-0 items-center gap-1.5">{footerControls}</div>
        </Surface>
        {deleteDialog}
      </>
    );
  }

  let streamStatus: ReactNode;
  if (warning) {
    streamStatus = <Badge tone="warning">Desactualizado</Badge>;
  } else if (isPublished) {
    streamStatus = <Badge tone="success" dot>Publicado</Badge>;
  }

  return (
    <>
      <MediaCard
        title={item.title}
        subtitle={
          <div className="flex flex-col gap-1">
            <span className="truncate">{isShort ? 'Short vertical' : 'Vídeo horizontal'}</span>
            {publication && isPublished ? (
              <PublicationSummaryRow publication={publication} youtubeConnected={youtubeConnected} compact />
            ) : null}
          </div>
        }
        posterUrl={item.posterUrl}
        posterAlt={item.title}
        fallback={<ReelCover seed={item.id} plain />}
        aspect={item.format}
        duration={item.durationSeconds === undefined ? undefined : durationLabel(item.durationSeconds)}
        status={streamStatus}
        badge={<Badge tone="neutral">{KIND_LABEL.stream}</Badge>}
        actions={
          <Button type="button" size="sm" variant="primary" onClick={(event) => onPlay(event.currentTarget)}>
            <Play aria-hidden />
            Reproducir
          </Button>
        }
        footer={footerControls}
        className={warning ? 'border-(--sp-warning)/45' : undefined}
      />
      {deleteDialog}
    </>
  );
}
