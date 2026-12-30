'use client';

import { useEffect, useRef, useState, type ReactElement, type ReactNode } from 'react';
import Link from 'next/link';
import {
  BarChart2,
  Download,
  ExternalLink,
  ImageDown,
  Link2,
  RefreshCw,
  Trash2,
} from 'lucide-react';
import { toast } from 'sonner';
import { demoPlaybackItem } from '@/lib/api/playback';
import {
  canonicalYouTubeUrl,
  extractYouTubeVideoId,
  findMatchingPublication,
  formatCompactCount,
  parseTagsText,
  publicationTargetForVideo,
  type VideoPublication,
} from '@/lib/api/publications';
import { upcomingPublishSlots, type PublishAssistant } from '@/lib/api/publish-assistant';
import { thumbnailExportUrl } from '@/lib/api/thumbnails';
import type { Video } from '@/lib/api/types';
import {
  PUBLISH_ASSISTANT_FAILED_COPY,
  PUBLISH_ASSISTANT_WAITING_COPY,
  copyPublishText,
  downloadPublishMP4,
  downloadPublishThumbnail,
  openYouTubeStudio,
  publishAssistantAvailability,
  publishMP4FileName,
  publishThumbnailFileName,
} from '@/lib/publish-actions';
import {
  loadPublishDraft,
  savePublishDraft,
  type EditablePublishDraft,
} from '@/lib/publish-draft';
import { BRAND_NAME } from '@/lib/product-name';
import {
  useDeleteVideoPublicationMutation,
  useRefreshPublicationStatsMutation,
  useUpsertVideoPublicationMutation,
  useVideoPublications,
  useYouTubeStatus,
} from '@/lib/studio-query/use-publications';
import {
  defaultPublishDraft,
  startingPublishDraft,
  withRecommendationChoice,
} from '@/lib/videos/publish-texts';
import { usePublishAssistant } from '@/lib/studio-query/use-videos';
import { cn } from '@/lib/utils';
import { Badge } from '@/components/ds/badge';
import { Button } from '@/components/ds/button';
import { Input } from '@/components/ds/input';
import { Surface } from '@/components/ds/surface';
import { PublishStep } from '@/components/videos/publish-step';
import { PublishTextsStep, type PublishCopyTarget } from '@/components/videos/publish-texts-step';
import { ThumbnailEditorialOptions, ThumbnailPicker } from '@/components/videos/thumbnail-picker';

const YOUTUBE_UPLOAD_GUIDE_URL = 'https://support.google.com/youtube/answer/57407?hl=es';
const COPIED_FEEDBACK_MS = 2000;
const DRAFT_SAVE_DEBOUNCE_MS = 600;
const OTHER_SLOTS_MAX = 3;
const LINK_CLASS = 'text-(--sp-ink-1) underline decoration-(--sp-hairline-strong) underline-offset-4 hover:decoration-white';

type Draft = EditablePublishDraft;
type StepKey = 'download' | 'upload' | 'texts' | 'schedule' | 'published';
type Flash = { target: PublishCopyTarget } | null;

const FIELD_TARGETS = ['title', 'description', 'tags'] as const;
const STEP_ORDER: readonly StepKey[] = ['download', 'upload', 'texts', 'schedule', 'published'];

const COPIED_ANNOUNCEMENT: Record<PublishCopyTarget, string> = {
  title: 'Título copiado',
  description: 'Descripción copiada',
  tags: 'Etiquetas copiadas',
  all: 'Título, descripción y etiquetas copiados',
};

const COPY_FAILED: Record<PublishCopyTarget, string> = {
  title: 'No se pudo copiar el título.',
  description: 'No se pudo copiar la descripción.',
  tags: 'No se pudieron copiar las etiquetas.',
  all: 'No se pudo copiar el texto.',
};

type PublishStepsProps = {
  video: Video;
  file: Video;
  short?: string | null;
  onCoverSelected?: () => void;
};

function localDayLabel({ date, timeZone }: { date: string; timeZone: string }): string {
  const instant = new Date(`${date}T12:00:00Z`);
  if (Number.isNaN(instant.getTime())) return date;
  return new Intl.DateTimeFormat('es-ES', {
    timeZone,
    weekday: 'short',
    day: 'numeric',
    month: 'short',
  }).format(instant);
}

function ScheduleBody({ assistant }: { assistant: PublishAssistant }): ReactElement {
  const { schedule } = assistant;
  const [best, ...rest] = upcomingPublishSlots(schedule);
  const others = rest.slice(0, OTHER_SLOTS_MAX);
  const sources = schedule.sources.filter((source) => source.url !== YOUTUBE_UPLOAD_GUIDE_URL);
  return (
    <div className="flex flex-col gap-2.5">
      {best ? (
        <Surface level="z1" radius="control" className="flex flex-wrap items-baseline gap-x-6 gap-y-2 px-3.5 py-3">
          <p className="flex items-baseline gap-2">
            <span className="text-xs text-(--sp-ink-3)">Mejor hora</span>
            <strong className="font-mono text-[14px] font-semibold text-(--sp-ink-1) tabular-nums">
              {localDayLabel({ date: best.day.date, timeZone: schedule.timeZone })} · {best.slot.localTime}
            </strong>
          </p>
          {others.length > 0 ? (
            <p className="text-[13px] text-(--sp-ink-2)">
              <span className="text-xs text-(--sp-ink-3)">Otras: </span>
              <span className="font-mono tabular-nums">
                {others
                  .map(({ day, slot }) => `${localDayLabel({ date: day.date, timeZone: schedule.timeZone })} ${slot.localTime}`)
                  .join(' · ')}
              </span>
            </p>
          ) : null}
        </Surface>
      ) : (
        <p className="text-[13px] text-(--sp-ink-2)">No hay franjas en los próximos días.</p>
      )}
      <p className="text-xs text-(--sp-ink-3)">{schedule.caveat}</p>
      {sources.length > 0 ? (
        <p className="flex flex-wrap gap-x-3 gap-y-1 text-xs">
          {sources.map((source) => (
            <a
              key={source.url}
              href={source.url}
              target="_blank"
              rel="noopener noreferrer"
              className={cn('inline-flex items-center gap-1', LINK_CLASS)}
            >
              {source.title} <ExternalLink className="size-3" aria-hidden />
            </a>
          ))}
        </p>
      ) : null}
    </div>
  );
}

function PublishedStatsPanel({
  publication,
  youtubeConnected,
  refreshing,
  onRefresh,
}: {
  publication: VideoPublication;
  youtubeConnected: boolean;
  refreshing: boolean;
  onRefresh: () => void;
}): ReactElement {
  const hasStats = publication.viewCount !== undefined;
  return (
    <Surface level="z1" radius="control" className="flex flex-col gap-2.5 px-3.5 py-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Badge tone="success" dot>
            Publicado en YouTube
          </Badge>
          <a
            href={publication.url}
            target="_blank"
            rel="noopener noreferrer"
            className={cn('inline-flex items-center gap-1 text-xs font-medium', LINK_CLASS)}
          >
            Abrir vídeo <ExternalLink className="size-3" aria-hidden />
          </a>
        </div>
        {youtubeConnected ? (
          <Button
            type="button"
            variant="secondary"
            size="sm"
            loading={refreshing}
            loadingText="Leyendo…"
            onClick={onRefresh}
          >
            <RefreshCw className="size-3.5" aria-hidden />
            Actualizar estadísticas
          </Button>
        ) : (
          <Link href="/settings#youtube" className={cn('text-xs text-(--sp-ink-2)', LINK_CLASS)}>
            Conectar YouTube para ver estadísticas
          </Link>
        )}
      </div>

      {hasStats ? (
        <div className="flex flex-wrap items-center gap-x-5 gap-y-1.5 text-xs text-(--sp-ink-2)">
          <span className="inline-flex items-center gap-1 font-mono text-(--sp-ink-1) tabular-nums">
            <BarChart2 className="size-3.5 text-(--sp-ink-3)" aria-hidden />
            {formatCompactCount(publication.viewCount ?? 0)} vistas
          </span>
          {publication.likeCount !== undefined ? (
            <span className="font-mono tabular-nums">{formatCompactCount(publication.likeCount)} me gusta</span>
          ) : null}
          {publication.commentCount !== undefined ? (
            <span className="font-mono tabular-nums">{formatCompactCount(publication.commentCount)} comentarios</span>
          ) : null}
          {publication.avgViewPercentage !== undefined ? (
            <span className="font-mono tabular-nums">
              {publication.avgViewPercentage.toFixed(1).replace('.', ',')} % retención media
            </span>
          ) : null}
          {publication.statsUpdatedAt ? (
            <span className="text-(--sp-ink-3)">
              Actualizado: {new Date(publication.statsUpdatedAt).toLocaleString('es-ES')}
            </span>
          ) : null}
        </div>
      ) : (
        <p className="text-xs text-(--sp-ink-3)">
          {youtubeConnected
            ? 'Pulsa «Actualizar estadísticas» para consultar vistas y retención en YouTube.'
            : 'Enlace guardado en tu historial local.'}
        </p>
      )}
    </Surface>
  );
}

function ReadySteps({ video, file, short, onCoverSelected }: PublishStepsProps): ReactElement {
  const target = publicationTargetForVideo({ video, short });
  const assistantQuery = usePublishAssistant(video.id);
  const publicationsQuery = useVideoPublications({ jobId: target.jobId, variant: target.variant });
  const youtubeStatusQuery = useYouTubeStatus();
  const upsertPublication = useUpsertVideoPublicationMutation();
  const deletePublication = useDeleteVideoPublicationMutation();
  const refreshStats = useRefreshPublicationStatsMutation();

  const assistant = assistantQuery.data;
  const savedPublication = findMatchingPublication(publicationsQuery.data ?? [], target);
  const publicationsSettled = !publicationsQuery.isLoading || publicationsQuery.isError;
  const publicationsLoaded = publicationsQuery.data !== undefined;

  const [draft, setDraft] = useState<Draft>(() => defaultPublishDraft(video.title));
  const [urlInput, setUrlInput] = useState('');
  const [urlKey, setUrlKey] = useState<string | null>(null);
  const [downloaded, setDownloaded] = useState<string | null>(null);
  const [opened, setOpened] = useState(false);
  const [copiedTargets, setCopiedTargets] = useState<ReadonlySet<PublishCopyTarget>>(() => new Set());
  const [flash, setFlash] = useState<Flash>(null);
  const [withThumbnailTemplate, setWithThumbnailTemplate] = useState(false);
  const [thumbnailHeadline, setThumbnailHeadline] = useState(file.title);
  const [thumbnailHeadlineEdited, setThumbnailHeadlineEdited] = useState(false);
  const [draftSaving, setDraftSaving] = useState(false);
  const saveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const editedRevisionRef = useRef<string | null>(null);
  const textsKeyRef = useRef<string | null>(null);
  const serverTextsKeyRef = useRef<string | null>(null);

  const currentRevisionKey = `${video.id}:${target.revision}:${target.segmentId}`;
  useEffect(() => {
    if (!publicationsSettled || urlKey === currentRevisionKey) return;
    setUrlInput(savedPublication?.url ?? '');
    setUrlKey(currentRevisionKey);
  }, [currentRevisionKey, publicationsSettled, savedPublication, urlKey]);

  useEffect(() => {
    const textsKey = [
      currentRevisionKey,
      assistant === undefined ? 'video' : 'assistant',
      publicationsLoaded ? 'saved' : 'local',
    ].join(':');
    if (!publicationsSettled || textsKeyRef.current === textsKey) return;
    textsKeyRef.current = textsKey;
    const edited = editedRevisionRef.current === currentRevisionKey;
    if (publicationsLoaded && (!edited || savedPublication === null)) serverTextsKeyRef.current = currentRevisionKey;
    if (edited) {
      setDraft((current) => withRecommendationChoice(current, assistant));
      return;
    }
    editedRevisionRef.current = null;
    const starting = startingPublishDraft({
      videoTitle: video.title,
      savedPublication,
      localDraft: loadPublishDraft({ videoId: video.id, artifactRevision: video.artifactRevision }),
      assistant,
    });
    setDraft(starting);
    setCopiedTargets(new Set());
    if (!thumbnailHeadlineEdited && starting.title) setThumbnailHeadline(starting.title);
  }, [
    assistant,
    currentRevisionKey,
    publicationsLoaded,
    publicationsSettled,
    savedPublication,
    thumbnailHeadlineEdited,
    video.artifactRevision,
    video.id,
    video.title,
  ]);

  useEffect(() => {
    return () => {
      if (saveTimerRef.current !== null) clearTimeout(saveTimerRef.current);
    };
  }, []);

  function persistServerDraft(next: Draft): void {
    if (saveTimerRef.current !== null) clearTimeout(saveTimerRef.current);
    if (serverTextsKeyRef.current !== currentRevisionKey) return;
    saveTimerRef.current = setTimeout(() => {
      setDraftSaving(true);
      const keepPublished =
        savedPublication?.status === 'published' && extractYouTubeVideoId(savedPublication.url) !== null;
      void upsertPublication
        .mutateAsync({
          id: savedPublication?.id,
          ...target,
          url: keepPublished ? savedPublication.url : '',
          title: next.title,
          description: next.description,
          tags: parseTagsText(next.tagsText),
          status: keepPublished ? 'published' : 'draft',
        })
        .catch(() => undefined)
        .finally(() => setDraftSaving(false));
    }, DRAFT_SAVE_DEBOUNCE_MS);
  }

  function commitDraft(next: Draft): void {
    editedRevisionRef.current = currentRevisionKey;
    setDraft(next);
    savePublishDraft({ videoId: video.id, artifactRevision: video.artifactRevision, draft: next });
    persistServerDraft(next);
  }

  useEffect(() => {
    if (flash === null) return undefined;
    const timer = setTimeout(() => setFlash(null), COPIED_FEEDBACK_MS);
    return () => clearTimeout(timer);
  }, [flash]);

  function download(): void {
    if (!file.downloadUrl) return;
    downloadPublishMP4({ url: file.downloadUrl, title: file.title });
    toast('Descargando MP4', { description: `${publishMP4FileName(file.title)} → Descargas` });
    setDownloaded(file.downloadUrl);
  }

  const playback = demoPlaybackItem(file);
  const thumbnailDownloadUrl = playback?.thumbnailDownloadUrl;
  const coverTarget =
    playback && file.jobId
      ? {
          jobId: playback.jobId,
          variant: playback.variant,
          name: playback.artifactName.replace(/\.mp4$/, ''),
          revision: file.artifactRevision,
        }
      : null;

  function downloadThumbnail(): void {
    if (!thumbnailDownloadUrl) return;
    const url = thumbnailExportUrl(thumbnailDownloadUrl, {
      template: withThumbnailTemplate ? 'editorial' : 'none',
      title: thumbnailHeadline,
    });
    downloadPublishThumbnail({ url, title: file.title });
    toast('Descargando miniatura', { description: `${publishThumbnailFileName(file.title)} (1280×720)` });
  }

  function openStudio(): void {
    openYouTubeStudio();
    setOpened(true);
  }

  async function copy(targetKey: PublishCopyTarget, value: string): Promise<void> {
    try {
      await copyPublishText(value);
    } catch {
      toast(COPY_FAILED[targetKey]);
      return;
    }
    setFlash({ target: targetKey });
    setCopiedTargets((current) => (current.has(targetKey) ? current : new Set([...current, targetKey])));
  }

  const trimmedUrl = urlInput.trim();
  const parsedVideoId = extractYouTubeVideoId(trimmedUrl);
  const urlInvalid = trimmedUrl !== '' && parsedVideoId === null;
  const isPublished = savedPublication?.status === 'published' && savedPublication.url !== '';
  const urlChanged = isPublished && parsedVideoId !== null && canonicalYouTubeUrl(parsedVideoId) !== savedPublication.url;

  async function markPublished(): Promise<void> {
    if (parsedVideoId === null) return;
    if (saveTimerRef.current !== null) {
      clearTimeout(saveTimerRef.current);
      saveTimerRef.current = null;
    }
    const canonicalUrl = canonicalYouTubeUrl(parsedVideoId);
    try {
      const saved = await upsertPublication.mutateAsync({
        id: savedPublication?.id,
        ...target,
        url: canonicalUrl,
        title: draft.title,
        description: draft.description,
        tags: parseTagsText(draft.tagsText),
        status: 'published',
      });
      setUrlInput(saved.url);
      toast.success(isPublished ? 'Enlace actualizado' : 'Vídeo marcado como publicado');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'No se pudo guardar la publicación.');
    }
  }

  async function handleUnmark(): Promise<void> {
    if (!savedPublication) return;
    try {
      await deletePublication.mutateAsync(savedPublication.id);
      setUrlInput('');
      toast('Publicación eliminada del registro');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'No se pudo quitar el registro.');
    }
  }

  async function handleRefreshStats(): Promise<void> {
    if (!savedPublication) return;
    try {
      await refreshStats.mutateAsync(savedPublication.id);
      toast.success('Estadísticas actualizadas');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'No se pudieron actualizar las estadísticas.');
    }
  }

  const textsDone = copiedTargets.has('all') || FIELD_TARGETS.every((field) => copiedTargets.has(field));
  const downloadDone = downloaded !== null && downloaded === file.downloadUrl;
  const stepDone: Record<StepKey, boolean> = {
    download: downloadDone,
    upload: opened,
    texts: textsDone,
    schedule: false,
    published: isPublished,
  };
  const next = STEP_ORDER.find((step) => !stepDone[step]);

  let scheduleBody: ReactNode = null;
  if (assistant !== undefined) {
    scheduleBody = <ScheduleBody assistant={assistant} />;
  } else if (assistantQuery.isLoading) {
    scheduleBody = (
      <div className="h-12 w-full animate-pulse rounded-[var(--sp-radius-control)] bg-(--sp-surface-shell)" />
    );
  }

  return (
    <>
      <Surface level="z2" asChild>
        <ol aria-label="Pasos para publicar en YouTube">
          <PublishStep
            index={1}
            done={downloadDone}
            title="Descarga el MP4 y la miniatura"
            detail={
              <span className="font-mono text-xs text-(--sp-ink-2) [overflow-wrap:anywhere]">
                {publishMP4FileName(file.title)}
              </span>
            }
            action={
              <div className="flex flex-wrap items-center gap-2">
                {thumbnailDownloadUrl ? (
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    onClick={downloadThumbnail}
                  >
                    <ImageDown aria-hidden /> Descargar miniatura
                  </Button>
                ) : null}
                <Button
                  type="button"
                  variant={next === 'download' ? 'primary' : 'secondary'}
                  size="sm"
                  disabled={!file.downloadUrl}
                  onClick={download}
                >
                  <Download aria-hidden /> Descargar MP4
                </Button>
              </div>
            }
          >
            {thumbnailDownloadUrl ? (
              <ThumbnailEditorialOptions
                enabled={withThumbnailTemplate}
                onEnabledChange={setWithThumbnailTemplate}
                headline={thumbnailHeadline}
                onHeadlineChange={(value) => {
                  setThumbnailHeadlineEdited(true);
                  setThumbnailHeadline(value);
                }}
                inputId="publish-thumbnail-headline"
              />
            ) : null}
            {coverTarget && playback ? (
              <ThumbnailPicker
                target={coverTarget}
                title={file.title}
                format={playback.format}
                onSelected={onCoverSelected}
              />
            ) : null}
          </PublishStep>
          <PublishStep
            index={2}
            done={opened}
            title="Súbelo en YouTube Studio"
            detail={
              <>
                Crear → Subir vídeos y elige el MP4. {BRAND_NAME} no sube vídeos automáticamente.{' '}
                <a href={YOUTUBE_UPLOAD_GUIDE_URL} target="_blank" rel="noopener noreferrer" className={LINK_CLASS}>
                  Guía de YouTube
                </a>
              </>
            }
            action={
              <Button
                type="button"
                variant={next === 'upload' ? 'primary' : 'secondary'}
                size="sm"
                onClick={openStudio}
              >
                Abrir YouTube Studio <ExternalLink aria-hidden />
              </Button>
            }
          />
          <PublishTextsStep
            draft={draft}
            editable={publicationsSettled}
            assistant={assistant}
            assistantLoading={assistantQuery.isLoading}
            assistantError={assistantQuery.isError}
            assistantFetching={assistantQuery.isFetching}
            flash={flash?.target ?? null}
            textsDone={textsDone}
            draftSaving={draftSaving}
            onCommit={commitDraft}
            onCopy={(targetKey, value) => void copy(targetKey, value)}
            onRetryAssistant={() => void assistantQuery.refetch()}
          />
          <PublishStep index={4} done={false} title="Prográmalo" detail="En Visibilidad → Programar. Horas de Madrid.">
            {scheduleBody}
          </PublishStep>
          <PublishStep
            index={5}
            done={isPublished}
            title="Marca como publicado"
            detail="Pega la URL de tu vídeo o Short en YouTube para guardar el registro en Mis vídeos y consultar sus vistas."
            action={
              isPublished ? (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  loading={deletePublication.isPending}
                  onClick={() => void handleUnmark()}
                >
                  <Trash2 className="size-3.5" aria-hidden />
                  Quitar registro
                </Button>
              ) : null
            }
          >
            <div className="flex flex-col gap-3">
              <div className="flex flex-wrap items-start gap-2">
                <div className="flex min-w-[16rem] flex-1 flex-col gap-1">
                  <label htmlFor="publish-youtube-url" className="sr-only">
                    URL del vídeo en YouTube
                  </label>
                  <Input
                    id="publish-youtube-url"
                    type="url"
                    value={urlInput}
                    onChange={(event) => setUrlInput(event.currentTarget.value)}
                    placeholder="https://www.youtube.com/watch?v=... o https://youtu.be/..."
                    className="font-mono text-xs"
                    aria-invalid={urlInvalid || undefined}
                  />
                  {urlInvalid ? (
                    <p role="alert" className="text-xs text-(--sp-warning)">
                      Pega un enlace válido de YouTube (youtube.com/watch?v=…, youtu.be/… o youtube.com/shorts/…).
                    </p>
                  ) : null}
                </div>
                <Button
                  type="button"
                  variant={!isPublished || urlChanged ? 'primary' : 'secondary'}
                  size="sm"
                  disabled={parsedVideoId === null || (isPublished && !urlChanged)}
                  loading={upsertPublication.isPending}
                  loadingText="Guardando…"
                  onClick={() => void markPublished()}
                >
                  <Link2 className="size-3.5" aria-hidden />
                  {isPublished ? 'Actualizar enlace' : 'Marcar como publicado'}
                </Button>
              </div>

              {isPublished && savedPublication ? (
                <PublishedStatsPanel
                  publication={savedPublication}
                  youtubeConnected={youtubeStatusQuery.data?.connected === true}
                  refreshing={refreshStats.isPending}
                  onRefresh={() => void handleRefreshStats()}
                />
              ) : null}
            </div>
          </PublishStep>
        </ol>
      </Surface>
      <p className="sr-only" aria-live="polite">
        {flash === null ? '' : COPIED_ANNOUNCEMENT[flash.target]}
      </p>
    </>
  );
}

export function PublishSteps({ video, file, short, onCoverSelected }: PublishStepsProps): ReactElement {
  const availability = publishAssistantAvailability(video.status);
  if (availability === 'waiting') {
    return (
      <Surface level="z2" className="p-4 text-[13px] text-(--sp-ink-2)" role="status">
        {PUBLISH_ASSISTANT_WAITING_COPY}
      </Surface>
    );
  }
  if (availability === 'failed') {
    return (
      <Surface level="z2" className="border-(--sp-warning)/45 p-4 text-[13px] text-(--sp-warning)" role="alert">
        {PUBLISH_ASSISTANT_FAILED_COPY}
      </Surface>
    );
  }
  return <ReadySteps video={video} file={file} short={short} onCoverSelected={onCoverSelected} />;
}
