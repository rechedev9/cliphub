'use client';

import type { ReactElement, ReactNode } from 'react';
import { Check, Copy, ExternalLink, RefreshCw } from 'lucide-react';
import type { PublishAssistant, PublishRecommendation } from '@/lib/api/publish-assistant';
import type { EditablePublishDraft } from '@/lib/publish-draft';
import { publishTagsText, recommendedPublishDraft } from '@/lib/publish-actions';
import { cn } from '@/lib/utils';
import { Badge } from '@/components/ds/badge';
import { Button, DS_FOCUS_RING } from '@/components/ds/button';
import { Input } from '@/components/ds/input';
import { PublishStep } from '@/components/videos/publish-step';

const YOUTUBE_TITLE_MAX_LENGTH = 100;
const YOUTUBE_DESCRIPTION_MAX_LENGTH = 5000;
const LINK_CLASS = 'text-(--sp-ink-1) underline decoration-(--sp-hairline-strong) underline-offset-4 hover:decoration-white';

const TEXTAREA_CLASS = cn(
  'w-full min-w-0 rounded-[var(--sp-radius-control)] border border-(--sp-hairline-strong) bg-(--sp-surface-card) px-2.5 py-2 text-[13px] text-(--sp-ink-1)',
  'placeholder:text-(--sp-ink-3) transition-[border-color,background-color] duration-150 ease-out',
  'hover:border-white/25 focus-visible:border-white/45 focus-visible:bg-(--sp-surface-elevated)',
  'disabled:pointer-events-none disabled:opacity-45',
  DS_FOCUS_RING,
);

export type PublishCopyTarget = 'title' | 'description' | 'tags' | 'all';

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
  editable: boolean;
  note: string | undefined;
  onChoose: (recommendation: PublishRecommendation) => void;
};

function RecommendationPicker({
  recommendations,
  choice,
  editable,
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
                disabled={!editable}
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

type PublishTextsStepProps = {
  draft: EditablePublishDraft;
  editable: boolean;
  assistant: PublishAssistant | undefined;
  assistantLoading: boolean;
  assistantError: boolean;
  assistantFetching: boolean;
  flash: PublishCopyTarget | null;
  textsDone: boolean;
  draftSaving: boolean;
  onCommit: (draft: EditablePublishDraft) => void;
  onCopy: (target: PublishCopyTarget, value: string) => void;
  onRetryAssistant: () => void;
};

export function PublishTextsStep({
  draft,
  editable,
  assistant,
  assistantLoading,
  assistantError,
  assistantFetching,
  flash,
  textsDone,
  draftSaving,
  onCommit,
  onCopy,
  onRetryAssistant,
}: PublishTextsStepProps): ReactElement {
  const recommendation = assistant?.recommendations.find((candidate) => candidate.title === draft.choice);
  const keywords = recommendation?.keywords ?? assistant?.keywords ?? [];
  const templates = assistant?.recommendations.some((candidate) => candidate.template) === true;
  const trends = assistant?.trends;

  let suggestions: ReactNode = null;
  if (assistantError) {
    suggestions = (
      <div role="alert" className="flex flex-wrap items-center gap-x-2 gap-y-1">
        <p className="text-[13px] text-(--sp-warning)">No se pudieron preparar sugerencias.</p>
        <Button
          type="button"
          variant="secondary"
          size="sm"
          loading={assistantFetching}
          onClick={onRetryAssistant}
        >
          {assistantFetching ? null : <RefreshCw aria-hidden />}
          Reintentar
        </Button>
      </div>
    );
  } else if (assistantLoading) {
    suggestions = (
      <p role="status" className="text-[13px] text-(--sp-ink-3)">
        Preparando sugerencias…
      </p>
    );
  } else if (assistant !== undefined && assistant.recommendations.length > 1) {
    suggestions = (
      <RecommendationPicker
        recommendations={assistant.recommendations}
        choice={draft.choice}
        editable={editable}
        note={templates ? trends?.reason : undefined}
        onChoose={(choice) => {
          const picked = recommendedPublishDraft(choice);
          onCommit({
            choice: choice.title,
            title: picked.title,
            description: picked.description,
            tagsText: publishTagsText(picked.tags),
          });
        }}
      />
    );
  }

  return (
    <PublishStep
      index={3}
      done={textsDone}
      title="Copia título, descripción y etiquetas"
      detail="Pégalos en Detalles. Las etiquetas están en Mostrar más."
      action={
        <CopyButton
          copied={flash === 'all'}
          onCopy={() => onCopy('all', [draft.title, '', draft.description, '', draft.tagsText].join('\n'))}
        >
          Copiar todo
        </CopyButton>
      }
    >
      <div className="flex flex-col gap-4">
        {suggestions}
        <FieldRow
          id="publish-title"
          label="Título"
          counter={`${draft.title.length}/${YOUTUBE_TITLE_MAX_LENGTH}`}
          copied={flash === 'title'}
          onCopy={() => onCopy('title', draft.title)}
        >
          <Input
            id="publish-title"
            value={draft.title}
            readOnly={!editable}
            onChange={(event) => onCommit({ ...draft, title: event.currentTarget.value })}
            maxLength={YOUTUBE_TITLE_MAX_LENGTH}
          />
        </FieldRow>
        <FieldRow
          id="publish-description"
          label="Descripción"
          copied={flash === 'description'}
          onCopy={() => onCopy('description', draft.description)}
        >
          <textarea
            id="publish-description"
            value={draft.description}
            readOnly={!editable}
            onChange={(event) => onCommit({ ...draft, description: event.currentTarget.value })}
            maxLength={YOUTUBE_DESCRIPTION_MAX_LENGTH}
            className={cn(TEXTAREA_CLASS, 'min-h-40 max-h-[32rem] [field-sizing:content]')}
          />
        </FieldRow>
        <FieldRow
          id="publish-tags"
          label="Etiquetas"
          copied={flash === 'tags'}
          onCopy={() => onCopy('tags', draft.tagsText)}
        >
          <textarea
            id="publish-tags"
            value={draft.tagsText}
            readOnly={!editable}
            onChange={(event) => onCommit({ ...draft, tagsText: event.currentTarget.value })}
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
        <p className="text-xs text-(--sp-ink-3)">
          {draftSaving ? 'Guardando borrador en este PC…' : 'Los textos editados se guardan en este PC automáticamente.'}
        </p>
      </div>
    </PublishStep>
  );
}
