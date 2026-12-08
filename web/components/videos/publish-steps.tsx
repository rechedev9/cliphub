'use client';

import { useEffect, useState, type ReactElement, type ReactNode } from 'react';
import { Check, Copy, Download, ExternalLink, ImageDown, RefreshCw } from 'lucide-react';
import { toast } from 'sonner';
import { demoPlaybackItem } from '@/lib/api/playback';
import {
  upcomingPublishSlots,
  type PublishAssistant,
  type PublishRecommendation,
} from '@/lib/api/publish-assistant';
import { thumbnailExportUrl } from '@/lib/api/thumbnails';
import type { Video } from '@/lib/api/types';
import {
  PUBLISH_ASSISTANT_FAILED_COPY,
  PUBLISH_ASSISTANT_WAITING_COPY,
  copyPublishText,
  downloadPublishMP4,
  downloadPublishThumbnail,
  initialPublishDraft,
  openYouTubeStudio,
  publishAssistantAvailability,
  publishMP4FileName,
  publishTagsText,
  publishThumbnailFileName,
  recommendedPublishDraft,
  type PublishDraft,
} from '@/lib/publish-actions';
import {
  loadPublishDraft,
  savePublishDraft,
  type EditablePublishDraft,
} from '@/lib/publish-draft';
import { BRAND_NAME } from '@/lib/product-name';
import { usePublishAssistant } from '@/lib/studio-query/use-videos';
import { cn } from '@/lib/utils';
import { Badge } from '@/components/ds/badge';
import { Button, DS_FOCUS_RING } from '@/components/ds/button';
import { Input } from '@/components/ds/input';
import { Surface } from '@/components/ds/surface';
import { ThumbnailEditorialOptions, ThumbnailPicker } from '@/components/videos/thumbnail-picker';

const YOUTUBE_TITLE_MAX_LENGTH = 100;
const YOUTUBE_DESCRIPTION_MAX_LENGTH = 5000;
const YOUTUBE_UPLOAD_GUIDE_URL = 'https://support.google.com/youtube/answer/57407?hl=es';
const COPIED_FEEDBACK_MS = 2000;
const OTHER_SLOTS_MAX = 3;
const LINK_CLASS = 'text-(--sp-ink-1) underline decoration-(--sp-hairline-strong) underline-offset-4 hover:decoration-white';

const TEXTAREA_CLASS = cn(
  'w-full min-w-0 rounded-[var(--sp-radius-control)] border border-(--sp-hairline-strong) bg-(--sp-surface-card) px-2.5 py-2 text-[13px] text-(--sp-ink-1)',
  'placeholder:text-(--sp-ink-3) transition-[border-color,background-color] duration-150 ease-out',
  'hover:border-white/25 focus-visible:border-white/45 focus-visible:bg-(--sp-surface-elevated)',
  'disabled:pointer-events-none disabled:opacity-45',
  DS_FOCUS_RING,
);

type Draft = EditablePublishDraft;
type CopyTarget = 'title' | 'description' | 'tags' | 'all';
type StepKey = 'download' | 'upload' | 'texts';
type Flash = { target: CopyTarget } | null;

const FIELD_TARGETS = ['title', 'description', 'tags'] as const;
const STEP_ORDER: readonly StepKey[] = ['download', 'upload', 'texts'];

const COPIED_ANNOUNCEMENT: Record<CopyTarget, string> = {
  title: 'Título copiado',
  description: 'Descripción copiada',
  tags: 'Etiquetas copiadas',
  all: 'Título, descripción y etiquetas copiados',
};

const COPY_FAILED: Record<CopyTarget, string> = {
  title: 'No se pudo copiar el título.',
  description: 'No se pudo copiar la descripción.',
  tags: 'No se pudieron copiar las etiquetas.',
  all: 'No se pudo copiar el texto.',
};

type PublishStepsProps = { video: Video; file: Video; onCoverSelected?: () => void };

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

function editableDraft(draft: PublishDraft, choice: string | undefined): Draft {
  return { choice, title: draft.title, description: draft.description, tagsText: publishTagsText(draft.tags) };
}

type StepProps = {
  index: number;
  done: boolean;
  title: string;
  detail: ReactNode;
  action?: ReactNode;
  children?: ReactNode;
};

function Step({ index, done, title, detail, action, children }: StepProps): ReactElement {
  return (
    <li className="flex gap-3.5 border-t border-(--sp-hairline) p-4 first:border-t-0">
      <span
        aria-hidden
        className={cn(
          'flex size-7 shrink-0 items-center justify-center rounded-[var(--sp-radius-control)] border font-mono text-xs font-semibold tabular-nums',
          'transition-[background-color,border-color,color] duration-150 ease-out',
          done
            ? 'border-(--sp-success)/50 bg-(--sp-success)/14 text-(--sp-success)'
            : 'border-(--sp-hairline-strong) bg-(--sp-surface-shell) text-(--sp-ink-2)',
        )}
      >
        {done ? <Check className="size-4" /> : index}
      </span>
      <div className="flex min-w-0 flex-1 flex-col gap-4">
        <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2.5">
          <div className="flex min-w-0 flex-1 basis-64 flex-col gap-1">
            <h2 className="text-[15px] font-semibold text-(--sp-ink-1)">
              {title}
              {done ? <span className="sr-only"> (hecho)</span> : null}
            </h2>
            <p className="text-[13px] text-(--sp-ink-2)">{detail}</p>
          </div>
          {action}
        </div>
        {children}
      </div>
    </li>
  );
}

function CopyButton({
  copied,
  onCopy,
  children,
}: {
  copied: boolean;
  onCopy: () => void;
  children: ReactNode;
}): ReactElement {
  return (
    <Button type="button" variant="ghost" size="sm" onClick={onCopy}>
      {copied ? <Check className="size-3.5 text-(--sp-success)" aria-hidden /> : <Copy className="size-3.5" aria-hidden />}
      {copied ? 'Copiado' : children}
    </Button>
  );
}

type FieldRowProps = {
  id: string;
  label: string;
  counter?: string;
  copied: boolean;
  onCopy: () => void;
  children: ReactNode;
};

function FieldRow({ id, label, counter, copied, onCopy, children }: FieldRowProps): ReactElement {
  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex min-h-7 items-center justify-between gap-3">
        <label htmlFor={id} className="text-[13px] font-medium text-(--sp-ink-2)">
          {label}
        </label>
        <div className="flex items-center gap-2">
          {counter ? <span className="font-mono text-xs text-(--sp-ink-3) tabular-nums">{counter}</span> : null}
          <CopyButton copied={copied} onCopy={onCopy}>
            Copiar
          </CopyButton>
        </div>
      </div>
      {children}
    </div>
  );
}

type RecommendationPickerProps = {
  recommendations: PublishRecommendation[];
  choice: string | undefined;
  note: string | undefined;
  onChoose: (recommendation: PublishRecommendation) => void;
};

function RecommendationPicker({
  recommendations,
  choice,
  note,
  onChoose,
}: RecommendationPickerProps): ReactElement {
  const templates = recommendations.some((recommendation) => recommendation.template);
  return (
    <fieldset className="flex flex-col gap-1.5">
      <legend className="mb-1 text-[13px] font-medium text-(--sp-ink-2)">
        {templates ? 'Plantilla' : 'Título recomendado'}
      </legend>
      {note ? <p className="mb-1 text-xs text-(--sp-ink-3)">{note}</p> : null}
      <div className="divide-y divide-(--sp-hairline) overflow-hidden rounded-[var(--sp-radius-control)] border border-(--sp-hairline-strong) bg-(--sp-surface-shell)">
        {recommendations.map((recommendation) => {
          const active = recommendation.title === choice;
          return (
            <label
              key={recommendation.title}
              className={cn(
                'flex cursor-pointer items-start gap-3 px-3 py-2.5 transition-colors duration-150',
                'has-[:focus-visible]:outline-2 has-[:focus-visible]:-outline-offset-2 has-[:focus-visible]:outline-white/60',
                active ? 'bg-(--sp-surface-elevated)' : 'hover:bg-white/5',
              )}
            >
              <input
                type="radio"
                name="publish-recommendation"
                value={recommendation.title}
                checked={active}
                onChange={() => onChoose(recommendation)}
                className="mt-0.5 size-4 shrink-0 accent-white focus-visible:outline-none"
              />
              <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                {recommendation.template ? (
                  <span className="text-[13px] font-semibold text-(--sp-ink-1)">{recommendation.template}</span>
                ) : null}
                <span
                  className={cn(
                    'break-words text-[13px]',
                    recommendation.template ? 'text-(--sp-ink-2)' : 'text-(--sp-ink-1)',
                  )}
                >
                  {recommendation.title}
                </span>
                {active ? <span className="text-xs text-(--sp-ink-3)">{recommendation.rationale}</span> : null}
              </span>
              {recommendation.template ? null : (
                <Badge tone="neutral" mono>
                  {Math.round(recommendation.score)}/100
                </Badge>
              )}
            </label>
          );
        })}
      </div>
    </fieldset>
  );
}

function TextsSkeleton(): ReactElement {
  return (
    <div className="flex flex-col gap-3" role="status" aria-label="Preparando los textos">
      <div className="h-32 w-full animate-pulse rounded-[var(--sp-radius-control)] bg-(--sp-surface-shell)" />
      <div className="h-12 w-full animate-pulse rounded-[var(--sp-radius-control)] bg-(--sp-surface-shell)" />
      <div className="h-36 w-full animate-pulse rounded-[var(--sp-radius-control)] bg-(--sp-surface-shell)" />
    </div>
  );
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

function ReadySteps({ video, file, onCoverSelected }: PublishStepsProps): ReactElement {
  const assistantQuery = usePublishAssistant(video.id);
  const assistant = assistantQuery.data;

  const [draft, setDraft] = useState<Draft>({
    choice: undefined,
    title: video.title,
    description: '',
    tagsText: '',
  });
  const [hydratedKey, setHydratedKey] = useState<string | null>(null);
  const [downloaded, setDownloaded] = useState<string | null>(null);
  const [opened, setOpened] = useState(false);
  const [copiedTargets, setCopiedTargets] = useState<ReadonlySet<CopyTarget>>(() => new Set());
  const [flash, setFlash] = useState<Flash>(null);
  const [withThumbnailTemplate, setWithThumbnailTemplate] = useState(false);
  const [thumbnailHeadline, setThumbnailHeadline] = useState(file.title);
  const [thumbnailHeadlineEdited, setThumbnailHeadlineEdited] = useState(false);

  const currentRevisionKey = `${video.id}:${video.artifactRevision ?? ''}`;
  useEffect(() => {
    if (assistant === undefined || hydratedKey === currentRevisionKey) return;
    const saved = loadPublishDraft({ videoId: video.id, artifactRevision: video.artifactRevision });
    if (saved !== null) {
      const choice =
        saved.choice !== undefined && assistant.recommendations.some((recommendation) => recommendation.title === saved.choice)
          ? saved.choice
          : undefined;
      setDraft({ ...saved, choice });
      if (!thumbnailHeadlineEdited && saved.title) setThumbnailHeadline(saved.title);
    } else {
      const initial = initialPublishDraft(assistant);
      const choice = assistant.recommendations.find((recommendation) => recommendation.title === initial.title)?.title;
      setDraft(editableDraft(initial, choice));
      if (!thumbnailHeadlineEdited && initial.title) setThumbnailHeadline(initial.title);
    }
    setCopiedTargets(new Set());
    setHydratedKey(currentRevisionKey);
  }, [assistant, currentRevisionKey, hydratedKey, thumbnailHeadlineEdited, video.artifactRevision, video.id]);

  function commitDraft(next: Draft): void {
    setDraft(next);
    savePublishDraft({ videoId: video.id, artifactRevision: video.artifactRevision, draft: next });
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

  async function copy(target: CopyTarget, value: string): Promise<void> {
    try {
      await copyPublishText(value);
    } catch {
      toast(COPY_FAILED[target]);
      return;
    }
    setFlash({ target });
    setCopiedTargets((current) => (current.has(target) ? current : new Set([...current, target])));
  }

  const textsDone = copiedTargets.has('all') || FIELD_TARGETS.every((field) => copiedTargets.has(field));
  const downloadDone = downloaded !== null && downloaded === file.downloadUrl;
  const stepDone: Record<StepKey, boolean> = { download: downloadDone, upload: opened, texts: textsDone };
  const next = STEP_ORDER.find((step) => !stepDone[step]);
  const recommendation = assistant?.recommendations.find((candidate) => candidate.title === draft.choice);
  const keywords = recommendation?.keywords ?? assistant?.keywords ?? [];
  const templates = assistant?.recommendations.some((candidate) => candidate.template) === true;
  const trends = assistant?.trends;

  let textsBody: ReactNode = <TextsSkeleton />;
  if (assistantQuery.isError) {
    textsBody = (
      <Surface
        level="z1"
        radius="control"
        role="alert"
        className="flex flex-wrap items-center justify-between gap-3 border-(--sp-warning)/40 p-3"
      >
        <p className="text-[13px] text-(--sp-warning)">No se pudieron preparar los textos.</p>
        <Button type="button" variant="secondary" size="sm" onClick={() => void assistantQuery.refetch()}>
          <RefreshCw aria-hidden /> Reintentar
        </Button>
      </Surface>
    );
  } else if (assistant !== undefined) {
    textsBody = (
      <div className="flex flex-col gap-4">
        {assistant.recommendations.length > 1 ? (
          <RecommendationPicker
            recommendations={assistant.recommendations}
            choice={draft.choice}
            note={templates ? trends?.reason : undefined}
            onChoose={(choice) => commitDraft(editableDraft(recommendedPublishDraft(choice), choice.title))}
          />
        ) : null}
        <FieldRow
          id="publish-title"
          label="Título"
          counter={`${draft.title.length}/${YOUTUBE_TITLE_MAX_LENGTH}`}
          copied={flash?.target === 'title'}
          onCopy={() => void copy('title', draft.title)}
        >
          <Input
            id="publish-title"
            value={draft.title}
            onChange={(event) => commitDraft({ ...draft, title: event.currentTarget.value })}
            maxLength={YOUTUBE_TITLE_MAX_LENGTH}
          />
        </FieldRow>
        <FieldRow
          id="publish-description"
          label="Descripción"
          copied={flash?.target === 'description'}
          onCopy={() => void copy('description', draft.description)}
        >
          <textarea
            id="publish-description"
            value={draft.description}
            onChange={(event) => commitDraft({ ...draft, description: event.currentTarget.value })}
            maxLength={YOUTUBE_DESCRIPTION_MAX_LENGTH}
            className={cn(TEXTAREA_CLASS, 'min-h-40 max-h-[32rem] [field-sizing:content]')}
          />
        </FieldRow>
        <FieldRow
          id="publish-tags"
          label="Etiquetas"
          copied={flash?.target === 'tags'}
          onCopy={() => void copy('tags', draft.tagsText)}
        >
          <textarea
            id="publish-tags"
            value={draft.tagsText}
            onChange={(event) => commitDraft({ ...draft, tagsText: event.currentTarget.value })}
            className={cn(TEXTAREA_CLASS, 'min-h-16 [field-sizing:content]')}
            aria-describedby={keywords.length > 0 ? 'publish-keywords' : undefined}
          />
          {keywords.length > 0 ? (
            <p id="publish-keywords" className="text-xs text-(--sp-ink-3)">
              Palabras clave: <span className="text-(--sp-ink-2)">{keywords.join(' · ')}</span>
            </p>
          ) : null}
        </FieldRow>
        {trends?.available && trends.terms.length > 0 ? (
          <p className="text-xs text-(--sp-ink-3)">
            Tendencias recientes: <span className="text-(--sp-ink-2)">{trends.terms.join(' · ')}</span>
            {trends.sources.map((source) => (
              <a
                key={source.url}
                href={source.url}
                target="_blank"
                rel="noopener noreferrer"
                className={cn('ml-3 inline-flex items-center gap-1', LINK_CLASS)}
              >
                {source.title} <ExternalLink className="size-3" aria-hidden />
              </a>
            ))}
          </p>
        ) : null}
        {!templates && !trends?.available && trends?.reason ? (
          <p className="text-xs text-(--sp-ink-3)">{trends.reason}</p>
        ) : null}
      </div>
    );
  }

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
          <Step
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
          </Step>
          <Step
            index={2}
            done={opened}
            title="Súbelo en YouTube Studio"
            detail={
              <>
                Crear → Subir vídeos y elige el MP4. {BRAND_NAME} no se conecta a tu canal.{' '}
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
          <Step
            index={3}
            done={textsDone}
            title="Copia título, descripción y etiquetas"
            detail="Pégalos en Detalles. Las etiquetas están en Mostrar más."
            action={
              assistant !== undefined ? (
                <CopyButton
                  copied={flash?.target === 'all'}
                  onCopy={() => void copy('all', [draft.title, '', draft.description, '', draft.tagsText].join('\n'))}
                >
                  Copiar todo
                </CopyButton>
              ) : null
            }
          >
            {textsBody}
          </Step>
          <Step index={4} done={false} title="Prográmalo" detail="En Visibilidad → Programar. Horas de Madrid.">
            {scheduleBody}
          </Step>
        </ol>
      </Surface>
      <p className="sr-only" aria-live="polite">
        {flash === null ? '' : COPIED_ANNOUNCEMENT[flash.target]}
      </p>
    </>
  );
}

export function PublishSteps({ video, file, onCoverSelected }: PublishStepsProps): ReactElement {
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
  return <ReadySteps video={video} file={file} onCoverSelected={onCoverSelected} />;
}
