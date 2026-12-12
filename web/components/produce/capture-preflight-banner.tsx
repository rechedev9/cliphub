'use client';

import type { ReactElement, ReactNode } from 'react';
import Link from 'next/link';
import { AlertTriangle, Info, RefreshCw, ShieldAlert } from 'lucide-react';
import type { CapturePreflightFinding } from '@/lib/api/capture-preflight';
import { STORAGE_HREF } from '@/lib/clips/routes';
import { currentEdition } from '@/lib/edition-routes';
import { useCapturePreflight } from '@/lib/studio-query/use-capture-preflight';
import { cn } from '@/lib/utils';
import { Badge } from '@/components/ds/badge';
import { Button, DS_FOCUS_RING } from '@/components/ds/button';
import { Surface } from '@/components/ds/surface';

function findingTone(finding: CapturePreflightFinding): {
  readonly badge: 'danger' | 'warning';
  readonly label: string;
  readonly icon: ReactNode;
} {
  if (finding.severity === 'blocker') {
    return {
      badge: 'danger',
      label: 'Bloquea captura',
      icon: <ShieldAlert className="size-4 shrink-0 text-(--sp-danger)" aria-hidden />,
    };
  }
  if (finding.code === 'cs2_build_mismatch') {
    return {
      badge: 'warning',
      label: 'Aviso de versión',
      icon: <Info className="size-4 shrink-0 text-(--sp-warning)" aria-hidden />,
    };
  }
  return {
    badge: 'warning',
    label: 'Aviso',
    icon: <AlertTriangle className="size-4 shrink-0 text-(--sp-warning)" aria-hidden />,
  };
}

export function CapturePreflightBanner({
  jobId,
  className,
}: {
  readonly jobId?: string;
  readonly className?: string;
}): ReactElement | null {
  const isDesktop = currentEdition() === 'desktop';
  const preflightQuery = useCapturePreflight({ jobId, enabled: isDesktop });

  if (!isDesktop) return null;
  const report = preflightQuery.data;
  if (!report || report.findings.length === 0) return null;

  const hasBlocker = !report.can_launch_capture;
  const [warning] = report.findings;
  if (!hasBlocker && report.findings.length === 1 && warning?.code === 'cs2_build_mismatch' && warning.severity !== 'blocker') {
    return (
      <details className={cn('rounded-lg border border-(--sp-warning)/30 bg-(--sp-warning)/5 text-[13px]', className)}>
        <summary className={cn('cursor-pointer px-3 py-2 font-medium text-(--sp-warning)', DS_FOCUS_RING)}>
          Versión de CS2 distinta · Puedes grabar, pero la captura podría fallar
        </summary>
        <div className="space-y-2 px-3 pb-3 text-(--sp-ink-2)">
          <p>{warning.message}</p>
          <Button size="sm" variant="secondary" loading={preflightQuery.isFetching} onClick={() => void preflightQuery.refetch()}>
            <RefreshCw aria-hidden /> Volver a comprobar
          </Button>
        </div>
      </details>
    );
  }

  return (
    <Surface
      level="z2"
      radius="card"
      role={hasBlocker ? 'alert' : 'status'}
      className={cn(
        'flex flex-col gap-3 px-4 py-3',
        hasBlocker ? 'border-(--sp-danger)/45 bg-(--sp-danger)/10' : 'border-(--sp-warning)/45 bg-(--sp-warning)/10',
        className,
      )}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Badge tone={hasBlocker ? 'danger' : 'warning'} dot>
            {hasBlocker ? 'Captura bloqueada' : 'Avisos previos a la captura'}
          </Badge>
          {!hasBlocker && report.demo_compatibility?.mismatch ? (
            <span className="text-xs text-(--sp-ink-2)">
              Puedes lanzar la captura igualmente.
            </span>
          ) : null}
        </div>
        <Button
          type="button"
          variant="secondary"
          size="sm"
          loading={preflightQuery.isFetching}
          loadingText="Comprobando…"
          onClick={() => void preflightQuery.refetch()}
        >
          <RefreshCw className="size-3.5" aria-hidden />
          Volver a comprobar
        </Button>
      </div>

      <ul className="flex flex-col gap-2">
        {report.findings.map((finding) => {
          const tone = findingTone(finding);
          return (
            <li
              key={finding.code}
              className="flex flex-col gap-1 rounded-[var(--sp-radius-control)] border border-(--sp-hairline) bg-(--sp-surface-card)/80 px-3 py-2 text-xs"
            >
              <div className="flex flex-wrap items-center gap-2">
                {tone.icon}
                <span className="font-semibold text-(--sp-ink-1)">{finding.title}</span>
                <Badge tone={tone.badge} size="sm">
                  {tone.label}
                </Badge>
              </div>
              <p className="leading-relaxed text-(--sp-ink-2)">
                {finding.message}
                {finding.code === 'low_disk_space' ? (
                  <>
                    {' '}
                    <Link
                      href={STORAGE_HREF}
                      className={cn(
                        'text-(--sp-ink-1) underline decoration-(--sp-hairline-strong) underline-offset-4 hover:decoration-(--sp-ink-1)',
                        DS_FOCUS_RING,
                      )}
                    >
                      Abrir Almacenamiento
                    </Link>
                  </>
                ) : null}
              </p>
            </li>
          );
        })}
      </ul>
    </Surface>
  );
}
