'use client';

import type { ReactNode } from 'react';
import { BarChart2, ExternalLink, RefreshCw } from 'lucide-react';
import { toast } from 'sonner';
import { formatCompactCount, type VideoPublication } from '@/lib/api/publications';
import { useRefreshPublicationStatsMutation } from '@/lib/studio-query/use-publications';
import { cn } from '@/lib/utils';
import { Badge } from '@/components/ds/badge';
import { Button, DS_FOCUS_RING } from '@/components/ds/button';

export function PublicationSummaryRow({
  publication,
  youtubeConnected,
  compact = false,
}: {
  publication: VideoPublication;
  youtubeConnected: boolean;
  compact?: boolean;
}): ReactNode {
  const refreshMutation = useRefreshPublicationStatsMutation();
  if (publication.status !== 'published' || publication.url === '') return null;

  const refresh = (): void => {
    void refreshMutation
      .mutateAsync(publication.id)
      .then(() => toast.success('Estadísticas actualizadas'))
      .catch((err: unknown) => {
        toast.error(err instanceof Error ? err.message : 'No se pudieron actualizar las estadísticas.');
      });
  };

  return (
    <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-(--sp-ink-2)">
      <a
        href={publication.url}
        target="_blank"
        rel="noopener noreferrer"
        className={cn(
          'inline-flex items-center gap-1 font-medium text-(--sp-ink-1) underline decoration-(--sp-hairline-strong) underline-offset-4 hover:decoration-white',
          DS_FOCUS_RING,
        )}
      >
        Ver en YouTube
        <ExternalLink className="size-3" aria-hidden />
      </a>
      {publication.viewCount !== undefined ? (
        <span className="inline-flex items-center gap-1 font-mono text-(--sp-ink-1) tabular-nums">
          <BarChart2 className="size-3 text-(--sp-ink-3)" aria-hidden />
          {formatCompactCount(publication.viewCount)} vistas
        </span>
      ) : null}
      {!compact && publication.avgViewPercentage !== undefined ? (
        <span className="font-mono text-(--sp-ink-3) tabular-nums">
          {publication.avgViewPercentage.toFixed(0)} % ret.
        </span>
      ) : null}
      {youtubeConnected ? (
        <Button
          type="button"
          size="icon-sm"
          variant="ghost"
          className="size-6"
          aria-label="Actualizar estadísticas de YouTube"
          title="Actualizar estadísticas de YouTube"
          loading={refreshMutation.isPending}
          onClick={refresh}
        >
          <RefreshCw className="size-3" aria-hidden />
        </Button>
      ) : null}
    </div>
  );
}

export function LotePublishedBadge({ publications }: { publications: readonly VideoPublication[] }): ReactNode {
  const published = publications.filter((pub) => pub.status === 'published' && pub.url !== '');
  if (published.length === 0) return null;
  const totalViews = published.reduce((sum, pub) => sum + (pub.viewCount ?? 0), 0);
  const hasViews = published.some((pub) => pub.viewCount !== undefined);
  return (
    <Badge tone="success" dot>
      {published.length} {published.length === 1 ? 'publicado' : 'publicados'}
      {hasViews ? ` · ${formatCompactCount(totalViews)} vistas` : ''}
    </Badge>
  );
}
