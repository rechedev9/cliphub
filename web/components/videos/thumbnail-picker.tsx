'use client';

import { useState, type ReactElement, type ReactNode } from 'react';
import { Check, Download, ImageDown, RefreshCw } from 'lucide-react';
import { toast } from 'sonner';
import { thumbnailExportUrl, type CoverCandidate, type CoverTarget } from '@/lib/api/thumbnails';
import { downloadPublishThumbnail, publishThumbnailFileName } from '@/lib/publish-actions';
import { useCoverCandidates, useSelectVideoCoverMutation } from '@/lib/studio-query/use-videos';
import { cn } from '@/lib/utils';
import { Badge } from '@/components/ds/badge';
import { Button, DS_FOCUS_RING } from '@/components/ds/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ds/dialog';
import { Input } from '@/components/ds/input';
import { Surface } from '@/components/ds/surface';
import { Switch } from '@/components/ds/switch';

export type ThumbnailPickerProps = {
  target: CoverTarget;
  title: string;
  format: '9:16' | '16:9';
  thumbnailDownloadUrl?: string;
  onSelected?: () => void;
  className?: string;
};

function formatSecondLabel(seconds: number): string {
  const total = Math.max(0, Math.floor(seconds));
  const mins = Math.floor(total / 60);
  const secs = total % 60;
  return `${mins}:${String(secs).padStart(2, '0')}`;
}

function candidateTitle(candidate: CoverCandidate): string {
  const parts = [`Baja ${candidate.index + 1}`];
  if (candidate.weapon) parts.push(candidate.weapon);
  if (candidate.victim) parts.push(`a ${candidate.victim}`);
  return parts.join(' · ');
}

function candidateMeta(candidate: CoverCandidate): string {
  const badges: string[] = [];
  if (candidate.headshot) badges.push('HS');
  if (candidate.wallbang) badges.push('WB');
  if (candidate.clutchVs && candidate.clutchVs > 0) {
    badges.push(candidate.clutchWon ? `1v${candidate.clutchVs} ganado` : `1v${candidate.clutchVs}`);
  }
  return badges.join(' · ');
}

export type ThumbnailEditorialOptionsProps = {
  enabled: boolean;
  onEnabledChange: (enabled: boolean) => void;
  headline: string;
  onHeadlineChange: (headline: string) => void;
  inputId: string;
  className?: string;
};

export function ThumbnailEditorialOptions({
  enabled,
  onEnabledChange,
  headline,
  onHeadlineChange,
  inputId,
  className,
}: ThumbnailEditorialOptionsProps): ReactElement {
  return (
    <Surface
      level="z1"
      radius="control"
      className={cn('flex flex-col gap-2 px-3 py-2.5', className)}
    >
      <div className="flex items-center justify-between gap-3">
        <label htmlFor={inputId} className="text-[13px] font-medium text-(--sp-ink-1)">
          Con texto y logo del canal
        </label>
        <Switch
          checked={enabled}
          onCheckedChange={onEnabledChange}
          aria-label="Con texto y logo del canal"
        />
      </div>
      {enabled ? (
        <Input
          id={inputId}
          value={headline}
          onChange={(event) => onHeadlineChange(event.currentTarget.value)}
          placeholder="Titular para la miniatura"
          maxLength={120}
          aria-label="Texto de la miniatura"
        />
      ) : null}
    </Surface>
  );
}

export function ThumbnailPicker({
  target,
  title,
  format,
  thumbnailDownloadUrl,
  onSelected,
  className,
}: ThumbnailPickerProps): ReactNode {
  const candidatesQuery = useCoverCandidates(target);
  const selectMutation = useSelectVideoCoverMutation();
  const [withTemplate, setWithTemplate] = useState(false);
  const [headline, setHeadline] = useState(title);

  const handleSelect = async (candidate: CoverCandidate): Promise<void> => {
    try {
      await selectMutation.mutateAsync({
        jobId: target.jobId,
        variant: target.variant,
        name: target.name,
        revision: target.revision,
        killIndex: candidate.index,
      });
      toast('Miniatura actualizada', {
        description: `${candidateTitle(candidate)} (${formatSecondLabel(candidate.timeSeconds)})`,
      });
      onSelected?.();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'No se pudo cambiar la miniatura.';
      toast.error(msg);
    }
  };

  if (candidatesQuery.isLoading) {
    return (
      <div
        role="status"
        aria-label="Cargando fotogramas de bajas"
        className={cn('grid grid-cols-3 gap-2 sm:grid-cols-4', className)}
      >
        {Array.from({ length: 3 }).map((_, index) => (
          <div
            key={index}
            className={cn(
              'w-full animate-pulse rounded-[var(--sp-radius-control)] bg-(--sp-surface-shell)',
              format === '9:16' ? 'aspect-[9/16]' : 'aspect-video',
            )}
          />
        ))}
      </div>
    );
  }

  if (candidatesQuery.isError) {
    return (
      <Surface
        level="z1"
        radius="control"
        role="alert"
        className={cn('flex flex-wrap items-center justify-between gap-2 border-(--sp-warning)/40 p-3', className)}
      >
        <p className="text-xs text-(--sp-warning)">No se pudieron cargar los fotogramas de las bajas.</p>
        <Button type="button" variant="secondary" size="sm" onClick={() => void candidatesQuery.refetch()}>
          <RefreshCw aria-hidden />
          Reintentar
        </Button>
      </Surface>
    );
  }

  const data = candidatesQuery.data;
  if (!data || data.candidates.length === 0) return null;

  const isVertical = format === '9:16';

  return (
    <div className={cn('flex flex-col gap-2.5', className)}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className="text-[13px] font-medium text-(--sp-ink-2)">Elegir fotograma de miniatura</span>
          <Badge tone="neutral" mono>
            {data.candidates.length} {data.candidates.length === 1 ? 'baja' : 'bajas'}
          </Badge>
        </div>
        {thumbnailDownloadUrl ? (
          <Button
            type="button"
            variant="secondary"
            size="sm"
            onClick={() => {
              const url = thumbnailExportUrl(thumbnailDownloadUrl, {
                template: withTemplate ? 'editorial' : 'none',
                title: headline,
              });
              downloadPublishThumbnail({ url, title });
              toast('Descargando miniatura', { description: `${publishThumbnailFileName(title)} (1280×720)` });
            }}
          >
            <Download aria-hidden />
            Descargar miniatura
          </Button>
        ) : null}
      </div>

      {thumbnailDownloadUrl ? (
        <ThumbnailEditorialOptions
          enabled={withTemplate}
          onEnabledChange={setWithTemplate}
          headline={headline}
          onHeadlineChange={setHeadline}
          inputId="picker-thumbnail-headline"
        />
      ) : null}

      <div
        role="group"
        aria-label="Fotogramas por baja"
        className={cn(
          'grid gap-2',
          isVertical ? 'grid-cols-3 sm:grid-cols-4 md:grid-cols-5' : 'grid-cols-2 sm:grid-cols-3',
        )}
      >
        {data.candidates.map((candidate) => {
          const active = data.selectedIndex === candidate.index;
          const extra = candidateMeta(candidate);
          return (
            <button
              key={candidate.index}
              type="button"
              disabled={selectMutation.isPending}
              aria-pressed={active}
              onClick={() => void handleSelect(candidate)}
              className={cn(
                'group relative flex flex-col overflow-hidden rounded-[var(--sp-radius-control)] border text-left transition-colors duration-150',
                'bg-(--sp-surface-shell) disabled:pointer-events-none disabled:opacity-60',
                active
                  ? 'border-(--sp-brand-pulse) ring-1 ring-(--sp-brand-pulse)'
                  : 'border-(--sp-hairline-strong) hover:border-white/35',
                DS_FOCUS_RING,
              )}
            >
              <div className={cn('relative w-full overflow-hidden bg-(--sp-canvas)', isVertical ? 'aspect-[9/16]' : 'aspect-video')}>
                <img
                  src={candidate.previewUrl}
                  alt={candidateTitle(candidate)}
                  loading="lazy"
                  decoding="async"
                  className="size-full object-cover transition-transform duration-150 group-hover:scale-[1.03]"
                />
                <span className="absolute bottom-1.5 left-1.5 rounded bg-black/75 px-1.5 py-0.5 font-mono text-[11px] font-medium text-white tabular-nums">
                  {formatSecondLabel(candidate.timeSeconds)}
                </span>
                {active ? (
                  <span className="absolute top-1.5 right-1.5 inline-flex items-center gap-1 rounded bg-(--sp-brand-pulse) px-1.5 py-0.5 text-[11px] font-semibold text-white">
                    <Check className="size-3" aria-hidden />
                    Activa
                  </span>
                ) : null}
              </div>
              <div className="flex flex-col gap-0.5 px-2 py-1.5">
                <span className="truncate text-xs font-medium text-(--sp-ink-1)">
                  {candidate.weapon || `Baja ${candidate.index + 1}`}
                </span>
                <span className="truncate text-[11px] text-(--sp-ink-3)">
                  {candidate.victim ? `a ${candidate.victim}` : `Baja ${candidate.index + 1}`}
                  {extra ? ` · ${extra}` : ''}
                </span>
              </div>
            </button>
          );
        })}
      </div>
    </div>
  );
}

export type ThumbnailPickerDialogProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  target: CoverTarget;
  title: string;
  format: '9:16' | '16:9';
  thumbnailDownloadUrl?: string;
  onSelected?: () => void;
};

export function ThumbnailPickerDialog({
  open,
  onOpenChange,
  target,
  title,
  format,
  thumbnailDownloadUrl,
  onSelected,
}: ThumbnailPickerDialogProps): ReactElement {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[85dvh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <ImageDown className="size-4 text-(--sp-ink-2)" aria-hidden />
            Elegir miniatura
          </DialogTitle>
          <DialogDescription>
            Elige el fotograma de una baja de {title} como portada activa. Al descargar la miniatura se exporta en JPEG 1280×720 para YouTube.
          </DialogDescription>
        </DialogHeader>
        {open ? (
          <ThumbnailPicker
            target={target}
            title={title}
            format={format}
            thumbnailDownloadUrl={thumbnailDownloadUrl}
            onSelected={onSelected}
          />
        ) : null}
      </DialogContent>
    </Dialog>
  );
}
