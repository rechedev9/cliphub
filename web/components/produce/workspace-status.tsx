'use client';

import type { ReactNode } from 'react';
import { AlertTriangle, PlugZap, RefreshCw } from 'lucide-react';
import { loadErrorMessage, offlineMessage } from '@/lib/load-error';
import { BRAND_NAME } from '@/lib/product-name';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ds/button';
import { EmptyState } from '@/components/ds/empty-state';
import { ProgressBar } from '@/components/ds/progress-bar';
import { Surface } from '@/components/ds/surface';

function formatElapsed(seconds: number): string {
  const total = Math.max(0, Math.floor(seconds));
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const secs = String(total % 60).padStart(2, '0');
  return hours > 0 ? `${hours}:${String(minutes).padStart(2, '0')}:${secs}` : `${minutes}:${secs}`;
}

export function OperationProgress({
  stage,
  detail,
  percent,
  elapsedSec,
  tone = 'brand',
  className,
}: {
  stage: string;
  detail?: ReactNode;
  percent?: number;
  elapsedSec?: number;
  tone?: 'brand' | 'neutral' | 'success' | 'warning' | 'danger';
  className?: string;
}): ReactNode {
  const determinate = percent !== undefined;
  const pct = determinate ? Math.min(100, Math.max(0, Math.round(percent))) : null;

  return (
    <div role="status" aria-live="polite" className={cn('flex flex-col gap-2', className)}>
      <div className="flex items-baseline justify-between gap-3">
        <span className="min-w-0 truncate text-xs font-medium text-(--sp-ink-1)">{stage}</span>
        <span className="flex shrink-0 items-baseline gap-2.5 font-mono text-xs tabular-nums text-(--sp-ink-2)">
          {pct !== null ? <span>{pct} %</span> : null}
          {elapsedSec !== undefined ? (
            <span className="text-(--sp-ink-3)" title="Tiempo transcurrido">
              {formatElapsed(elapsedSec)}
            </span>
          ) : null}
        </span>
      </div>
      <ProgressBar value={pct} indeterminate={!determinate} tone={tone} size="sm" label={stage} />
      {detail ? <p className="text-xs text-(--sp-ink-3)">{detail}</p> : null}
    </div>
  );
}

export function OfflineBanner({
  offline,
  onRetry,
  className,
}: {
  offline: boolean;
  onRetry: () => void;
  className?: string;
}): ReactNode {
  return (
    <Surface
      level="z2"
      radius="card"
      role="alert"
      className={cn(
        'flex flex-wrap items-center gap-3 px-4 py-3',
        offline ? 'border-(--sp-danger)/45' : 'border-(--sp-warning)/45',
        className,
      )}
    >
      <span
        aria-hidden
        className={cn(
          'grid size-8 shrink-0 place-items-center rounded-[var(--sp-radius-control)] border',
          offline
            ? 'border-(--sp-danger)/40 bg-(--sp-danger)/12 text-(--sp-danger)'
            : 'border-(--sp-warning)/40 bg-(--sp-warning)/12 text-(--sp-warning)',
        )}
      >
        <PlugZap className="size-4" />
      </span>
      <p className="min-w-0 flex-1 text-[13px] text-(--sp-ink-2)">
        <span className={cn('font-semibold', offline ? 'text-(--sp-danger)' : 'text-(--sp-warning)')}>
          {offline ? `${BRAND_NAME} perdió la conexión interna` : 'La última actualización falló'}
        </span>
        {' · '}
        {offline
          ? 'Cierra y vuelve a abrir la aplicación; la lista sigue tal cual estaba.'
          : 'Lo que ves puede estar desactualizado.'}
      </p>
      <Button type="button" variant="secondary" size="sm" onClick={onRetry}>
        <RefreshCw aria-hidden />
        Reintentar ahora
      </Button>
    </Surface>
  );
}

export function LoadErrorPanel({
  error,
  kind,
  title,
  onRetry,
  actions,
}: {
  error?: unknown;
  kind?: 'offline' | 'error';
  title: string;
  onRetry?: () => void;
  actions?: ReactNode;
}): ReactNode {
  const isOffline = kind === 'offline' || (error !== undefined && loadErrorMessage({ error, lead: '' }).includes(offlineMessage()));
  let description = 'Vuelve a intentarlo en unos segundos.';
  if (error !== undefined) {
    description = loadErrorMessage({ error, lead: 'No se pudo completar la carga.' });
  } else if (isOffline) {
    description = offlineMessage();
  }

  return (
    <div role="alert">
      <EmptyState
        icon={isOffline ? <PlugZap /> : <AlertTriangle />}
        title={title}
        description={description}
        className={isOffline ? 'border-(--sp-warning)/40' : 'border-(--sp-danger)/40'}
        action={
          onRetry ? (
            <Button type="button" variant="primary" size="sm" onClick={onRetry}>
              <RefreshCw aria-hidden />
              Reintentar
            </Button>
          ) : undefined
        }
        secondaryAction={actions}
      />
    </div>
  );
}
