'use client';

import { useState, type ReactNode } from 'react';
import Link from 'next/link';
import { Download, Pencil, Play, Trash2 } from 'lucide-react';
import { HOOK_MODES, isHookMode, type HookMode, type HookVariantOutput } from '@/lib/api/types';
import { versionVideoUrl, type VideoVersion } from '@/lib/api/video-edit';
import type { ProduceFormat } from '@/lib/clips/routes';
import { editVideoHref } from '@/lib/clips/routes';
import { versionDateLabel, versionOptionsLabel } from '@/lib/produce/edit-capture';
import { useDeleteVideoVersionMutation, useVideoVersions } from '@/lib/studio-query/use-videos';
import { HookVariantsCompare } from '@/components/clips-hub/hook-variants-compare';
import { downloadMP4 } from '@/components/clips-hub/output-item';
import { Badge } from '@/components/ds/badge';
import { Button } from '@/components/ds/button';
import { ConfirmDialog } from '@/components/ds/confirm-dialog';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ds/dialog';
import { Surface } from '@/components/ds/surface';

export type VideoVersionsDialogProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  jobId: string;
  variant: string;
  format: ProduceFormat;
};

export function VideoVersionsDialog({
  open,
  onOpenChange,
  title,
  jobId,
  variant,
  format,
}: VideoVersionsDialogProps): ReactNode {
  const [playingRevision, setPlayingRevision] = useState<string | null>(null);
  const versionsQuery = useVideoVersions({ jobId, variant }, { enabled: open });

  const handleOpenChange = (nextOpen: boolean): void => {
    if (!nextOpen) setPlayingRevision(null);
    onOpenChange(nextOpen);
  };

  let body: ReactNode;
  if (versionsQuery.isLoading) {
    body = (
      <p role="status" className="text-[13px] text-(--sp-ink-2)">
        Leyendo versiones…
      </p>
    );
  } else if (versionsQuery.isError) {
    body = (
      <div className="flex flex-col items-start gap-3">
        <p role="alert" className="text-[13px] text-(--sp-danger)">
          No se pudieron leer las versiones. Comprueba que Studio sigue abierto.
        </p>
        <Button type="button" variant="secondary" size="sm" onClick={() => void versionsQuery.refetch()}>
          Reintentar
        </Button>
      </div>
    );
  } else if ((versionsQuery.data?.length ?? 0) > 0) {
    const versions = versionsQuery.data ?? [];
    body = (
      <ul className="flex flex-col gap-2" aria-label={`Versiones de ${title}`}>
        {versions.map((version) => (
          <VersionRow
            key={version.revision}
            version={version}
            title={title}
            jobId={jobId}
            variant={variant}
            format={format}
            playing={playingRevision === version.revision}
            onTogglePlay={() =>
              setPlayingRevision((current) => (current === version.revision ? null : version.revision))
            }
          />
        ))}
      </ul>
    );
  } else {
    body = (
      <p className="text-[13px] text-(--sp-ink-2)">
        Este vídeo aún no tiene versiones guardadas.
      </p>
    );
  }

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="max-h-[85dvh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>Versiones de {title}</DialogTitle>
          <DialogDescription>
            Cada edición crea una versión nueva y la tarjeta muestra la última. Studio no borra ninguna: bórralas tú cuando no las necesites.
          </DialogDescription>
        </DialogHeader>
        {body}
      </DialogContent>
    </Dialog>
  );
}

function buildVersionHookVariants({
  jobId,
  variant,
  revision,
  videos,
}: {
  jobId: string;
  variant: string;
  revision: string;
  videos: readonly string[];
}): HookVariantOutput[] {
  const byMode = new Map<HookMode, HookVariantOutput>();
  for (const videoName of videos) {
    if (!videoName.startsWith('hook-')) continue;
    const mode = videoName.slice(5);
    if (!isHookMode(mode)) continue;
    byMode.set(mode, {
      mode,
      name: videoName,
      url: versionVideoUrl({ jobId, variant, revision, name: videoName }),
    });
  }
  if (byMode.size < 2) return [];
  return HOOK_MODES.map((mode) => byMode.get(mode)).filter((entry): entry is HookVariantOutput => entry !== undefined);
}

type VersionRowProps = {
  version: VideoVersion;
  title: string;
  jobId: string;
  variant: string;
  format: ProduceFormat;
  playing: boolean;
  onTogglePlay: () => void;
};

function VersionRow({
  version,
  title,
  jobId,
  variant,
  format,
  playing,
  onTogglePlay,
}: VersionRowProps): ReactNode {
  const [error, setError] = useState<string | null>(null);
  const deleteMutation = useDeleteVideoVersionMutation();
  const name = version.videos[0];
  const url = name === undefined ? null : versionVideoUrl({ jobId, variant, revision: version.revision, name });
  const hookVariants = buildVersionHookVariants({ jobId, variant, revision: version.revision, videos: version.videos });
  const date = versionDateLabel(version.createdAt);

  const confirmDelete = async (): Promise<void> => {
    setError(null);
    try {
      await deleteMutation.mutateAsync({ jobId, variant, revision: version.revision });
    } catch {
      setError('No se pudo borrar la versión. Espera a que termine lo que Studio esté grabando o montando y prueba de nuevo.');
    }
  };

  return (
    <li>
      <Surface level="z1" radius="control" className="flex flex-col gap-3 px-3.5 py-2.5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex min-w-0 flex-col gap-1">
            <span className="flex items-center gap-2 text-[13px] font-semibold text-(--sp-ink-1)">
              {date}
              {version.current ? <Badge tone="success">En Mis vídeos</Badge> : null}
              {hookVariants.length >= 2 ? <Badge tone="brand">{hookVariants.length} ganchos A/B</Badge> : null}
            </span>
            <span className="text-xs text-(--sp-ink-2)">{versionOptionsLabel(version)}</span>
          </div>
          <div className="flex flex-wrap gap-1.5">
            <Button
              type="button"
              size="sm"
              variant="secondary"
              disabled={url === null}
              aria-pressed={playing}
              onClick={onTogglePlay}
            >
              <Play aria-hidden />
              {playing ? 'Ocultar' : 'Ver'}
            </Button>
            <Button
              type="button"
              size="sm"
              variant="secondary"
              disabled={url === null}
              onClick={() => url && downloadMP4(url, `${title} (${date})`)}
            >
              <Download aria-hidden />
              MP4
            </Button>
            <Button asChild size="sm" variant="secondary">
              <Link href={editVideoHref({ matchId: jobId, format, variant, revision: version.revision })}>
                <Pencil aria-hidden />
                Editar
              </Link>
            </Button>
            {version.current ? null : (
              <ConfirmDialog
                title={`¿Borrar la versión del ${date}?`}
                description="Se borra el MP4 de esta versión. No se puede deshacer."
                confirmLabel="Borrar versión"
                pendingLabel="Borrando…"
                onConfirm={confirmDelete}
                trigger={
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    className="text-(--sp-ink-2) hover:text-(--sp-danger)"
                    aria-label={`Borrar la versión del ${date}`}
                  >
                    <Trash2 aria-hidden />
                    Borrar
                  </Button>
                }
              />
            )}
          </div>
        </div>
        {playing && hookVariants.length >= 2 ? (
          <HookVariantsCompare variants={hookVariants} title={`${title} (${date})`} compact />
        ) : null}
        {playing && hookVariants.length < 2 && url ? (
          <video
            controls
            preload="metadata"
            src={url}
            className="max-h-80 w-full rounded-[var(--sp-radius-control)] bg-(--sp-canvas)"
            aria-label={`${title}, versión del ${date}`}
          />
        ) : null}
        {error ? (
          <p role="alert" className="text-[13px] text-(--sp-danger)">
            {error}
          </p>
        ) : null}
      </Surface>
    </li>
  );
}
