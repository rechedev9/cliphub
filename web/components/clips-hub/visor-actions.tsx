'use client';

import { useEffect, useRef, useState, type ReactNode } from 'react';
import Link from 'next/link';
import {
  Download,
  FolderOpen,
  History,
  ImageDown,
  Music,
  Pencil,
  Trash2,
  UploadCloud,
  type LucideIcon,
} from 'lucide-react';
import { toast } from 'sonner';
import { api } from '@/lib/api';
import { findMatchingPublication, publicationTargetForVideo } from '@/lib/api/publications';
import { VISOR_ACTION, type VisorAction } from '@/lib/clips/visor-actions';
import type { VisorEntry } from '@/lib/clips/visor-queue';
import { PRODUCE_FORMAT } from '@/lib/clips/routes';
import { downloadPublishThumbnail, publishThumbnailFileName } from '@/lib/publish-actions';
import { renderVideoFile } from '@/lib/clips/video-file';
import { deleteErrorMessage } from '@/lib/delete-error';
import { useRevealStorageFileMutation } from '@/lib/studio-query/use-storage';
import { useVideoPublications, useYouTubeStatus } from '@/lib/studio-query/use-publications';
import { useDeleteStreamVideoMutation } from '@/lib/studio-query/use-streams';
import { useDeleteLoteShortMutation, useDeleteVideoMutation } from '@/lib/studio-query/use-videos';
import { cn } from '@/lib/utils';
import { downloadMP4, downloadVideoMP4 } from '@/components/clips-hub/output-item';
import { PublicationSummaryRow } from '@/components/clips-hub/publication-badge';
import { visorCutHandoffMetadata } from '@/components/clips-hub/visor-reel';
import { Badge } from '@/components/ds/badge';
import { Button } from '@/components/ds/button';
import { ConfirmDialog } from '@/components/ds/confirm-dialog';
import { Surface } from '@/components/ds/surface';
import { AudioDefectList } from '@/components/videos/audio-defect-list';
import { LibraryMusicDialog } from '@/components/videos/library-music-dialog';
import { VideoVersionsDialog } from '@/components/videos/video-versions-dialog';

const ICON: Record<VisorAction['kind'], LucideIcon> = {
  [VISOR_ACTION.edit]: Pencil,
  [VISOR_ACTION.music]: Music,
  [VISOR_ACTION.publish]: UploadCloud,
  [VISOR_ACTION.openProject]: FolderOpen,
  [VISOR_ACTION.download]: Download,
  [VISOR_ACTION.delete]: Trash2,
};

const ACTION_CLASS = 'h-9 w-full justify-start gap-2.5 px-3 text-[13px] max-md:w-auto max-md:px-2.5';

export type VisorActionsProps = {
  entry: VisorEntry;
  onChange: () => void;
  onDeleted: () => void;
  onSecondaryMediaChange?: (active: boolean) => void;
  cutActionSlot?: ReactNode;
  className?: string;
};

export function VisorActions({
  entry,
  onChange,
  onDeleted,
  onSecondaryMediaChange,
  cutActionSlot,
  className,
}: VisorActionsProps): ReactNode {
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [musicOpen, setMusicOpen] = useState(false);
  const [versionsOpen, setVersionsOpen] = useState(false);
  const opener = useRef<HTMLButtonElement | null>(null);
  const { item, source } = entry;

  useEffect(() => {
    onSecondaryMediaChange?.(versionsOpen);
    return () => {
      onSecondaryMediaChange?.(false);
    };
  }, [versionsOpen, onSecondaryMediaChange]);

  const deleteVideoMutation = useDeleteVideoMutation();
  const deleteLoteMutation = useDeleteLoteShortMutation();
  const deleteStreamMutation = useDeleteStreamVideoMutation();
  const revealMutation = useRevealStorageFileMutation();
  const publicationsQuery = useVideoPublications();
  const youtubeStatusQuery = useYouTubeStatus();

  const cutHandoff = visorCutHandoffMetadata(entry);
  const demoVideo = source.kind === 'demo' ? source.video : null;
  const pubTarget =
    source.kind === 'demo'
      ? publicationTargetForVideo({ video: source.video, short: source.loteShort?.name })
      : {
          jobId: item.jobId,
          variant: item.variant,
          revision: item.revision,
          segmentId: source.clipId,
        };
  const publication = findMatchingPublication(publicationsQuery.data ?? [], pubTarget);
  const isPublished = publication?.status === 'published' && publication.url !== '';
  const youtubeConnected = youtubeStatusQuery.data?.connected === true;
  const canReveal = demoVideo !== null && demoVideo.jobId !== undefined && !entry.rendering && demoVideo.cinematic !== true;
  const canVersions =
    source.kind === 'demo' &&
    demoVideo !== null &&
    demoVideo.jobId !== undefined &&
    demoVideo.variant !== undefined &&
    demoVideo.recovered !== true &&
    source.loteShort === undefined;

  const download = (): void => {
    if (source.kind === 'demo' && source.loteShort !== undefined) {
      downloadMP4(source.loteShort.url, entry.title);
    } else if (source.kind === 'demo') {
      downloadVideoMP4(source.video);
    } else {
      downloadMP4(item.playbackUrl, item.title);
    }
  };

  const revealFolder = async (): Promise<void> => {
    try {
      const files = await api.listStorageFiles();
      const file = renderVideoFile(files.videos, item);
      if (file === undefined) {
        toast.error('No se encontró el MP4 en este PC.');
        return;
      }
      await revealMutation.mutateAsync(file.path);
    } catch {
      toast.error('No se pudo abrir la carpeta del vídeo.');
    }
  };

  const handleDelete = async (): Promise<void> => {
    try {
      if (source.kind === 'stream') {
        await deleteStreamMutation.mutateAsync({
          jobId: item.jobId,
          variant: item.variant,
          clipId: source.clipId,
        });
      } else if (source.loteShort !== undefined) {
        await deleteLoteMutation.mutateAsync({
          id: source.video.id,
          name: source.loteShort.name,
        });
      } else {
        await deleteVideoMutation.mutateAsync(source.video.id);
      }
      toast('Vídeo borrado.');
      onDeleted();
      onChange();
    } catch (err) {
      toast.error(deleteErrorMessage(err));
    }
  };

  const press = (action: VisorAction, button: HTMLButtonElement): void => {
    opener.current = button;
    if (action.kind === VISOR_ACTION.music) setMusicOpen(true);
    if (action.kind === VISOR_ACTION.download) download();
    if (action.kind === VISOR_ACTION.delete) setDeleteOpen(true);
  };

  const publishAction = entry.actions.find((action) => action.kind === VISOR_ACTION.publish);
  const secondaryActions = entry.actions.filter(
    (action) => action.kind !== VISOR_ACTION.publish && action.kind !== VISOR_ACTION.delete,
  );
  const deleteAction = entry.actions.find((action) => action.kind === VISOR_ACTION.delete);

  return (
    <Surface
      level="z2"
      role="group"
      aria-label={`Acciones de ${entry.title}`}
      data-cut-handoff-ready={cutHandoff.readyForCut ? 'true' : 'false'}
      data-cut-format={cutHandoff.format}
      data-cut-job-id={cutHandoff.jobId ?? undefined}
      data-cut-variant={cutHandoff.variant ?? undefined}
      data-cut-revision={cutHandoff.revision ?? undefined}
      className={cn('flex w-56 flex-col gap-2 p-2.5 max-md:w-full', className)}
    >
      {entry.rendering ? (
        <Badge tone="brand" dot pulse className="self-start">
          <span role="status">Renderizando cambios</span>
        </Badge>
      ) : null}

      <AudioDefectList warnings={item.warnings} />

      {publication && isPublished ? (
        <Surface level="z1" radius="control" className="flex flex-col gap-1.5 px-2.5 py-2">
          <Badge tone="success" dot className="self-start">
            Publicado en YouTube
          </Badge>
          <PublicationSummaryRow publication={publication} youtubeConnected={youtubeConnected} />
        </Surface>
      ) : null}

      <div className="flex flex-col gap-1 max-md:flex-row max-md:flex-wrap max-md:justify-center">
        {publishAction && 'href' in publishAction ? (
          <Button asChild variant="primary" className={cn(ACTION_CLASS, 'mb-1')}>
            <Link href={publishAction.href}>
              <UploadCloud aria-hidden />
              <span>{publishAction.label}</span>
            </Link>
          </Button>
        ) : null}

        {secondaryActions.map((action) => {
          const Icon = ICON[action.kind];
          if ('href' in action) {
            return (
              <Button key={action.kind} asChild variant="ghost" className={ACTION_CLASS}>
                <Link href={action.href}>
                  <Icon aria-hidden />
                  <span>{action.label}</span>
                </Link>
              </Button>
            );
          }
          return (
            <Button
              key={action.kind}
              type="button"
              variant="ghost"
              className={ACTION_CLASS}
              onClick={(event) => press(action, event.currentTarget)}
            >
              <Icon aria-hidden />
              <span>{action.label}</span>
            </Button>
          );
        })}

        {item.thumbnailDownloadUrl ? (
          <Button
            type="button"
            variant="ghost"
            className={ACTION_CLASS}
            onClick={() => {
              const url = item.thumbnailDownloadUrl;
              if (!url) return;
              downloadPublishThumbnail({ url, title: entry.title });
              toast('Descargando miniatura', { description: `${publishThumbnailFileName(entry.title)} (1280×720)` });
            }}
          >
            <ImageDown aria-hidden />
            <span>Descargar miniatura</span>
          </Button>
        ) : null}

        {canReveal ? (
          <Button
            type="button"
            variant="ghost"
            className={ACTION_CLASS}
            loading={revealMutation.isPending}
            onClick={() => void revealFolder()}
          >
            <FolderOpen aria-hidden />
            <span>Abrir carpeta</span>
          </Button>
        ) : null}

        {canVersions ? (
          <Button
            type="button"
            variant="ghost"
            className={ACTION_CLASS}
            onClick={(event) => {
              opener.current = event.currentTarget;
              setVersionsOpen(true);
            }}
          >
            <History aria-hidden />
            <span>Versiones</span>
          </Button>
        ) : null}

        {cutActionSlot ?? null}

        {deleteAction ? (
          <>
            <div className="my-1 h-px bg-(--sp-hairline) max-md:hidden" />
            <Button
              type="button"
              variant="ghost"
              className={cn(ACTION_CLASS, 'text-(--sp-ink-2) hover:bg-(--sp-danger)/12 hover:text-(--sp-danger)')}
              onClick={(event) => press(deleteAction, event.currentTarget)}
            >
              <Trash2 aria-hidden />
              <span>Eliminar</span>
            </Button>
          </>
        ) : null}
      </div>

      <ConfirmDialog
        open={deleteOpen}
        onOpenChange={setDeleteOpen}
        title="¿Borrar este vídeo?"
        description={
          <span className="break-words">
            <span className="font-medium text-(--sp-ink-1)">{entry.title}</span> y su MP4 se borrarán de este PC. No se puede deshacer.
          </span>
        }
        confirmLabel="Borrar vídeo"
        pendingLabel="Borrando…"
        onConfirm={handleDelete}
      />

      {source.kind === 'demo' && entry.actions.some((action) => action.kind === VISOR_ACTION.music) ? (
        <LibraryMusicDialog
          open={musicOpen}
          video={source.video}
          onOpenChange={setMusicOpen}
          onApplied={onChange}
          onCloseAutoFocus={(event) => {
            event.preventDefault();
            opener.current?.focus({ preventScroll: true });
          }}
        />
      ) : null}

      {canVersions && demoVideo.jobId && demoVideo.variant ? (
        <VideoVersionsDialog
          open={versionsOpen}
          onOpenChange={setVersionsOpen}
          title={entry.title}
          jobId={demoVideo.jobId}
          variant={demoVideo.variant}
          format={PRODUCE_FORMAT.short}
        />
      ) : null}
    </Surface>
  );
}
