'use client';

import type { ReactNode } from 'react';
import { AlertTriangle } from 'lucide-react';
import { Button } from '@/components/ds/button';

export function StreamFooter({
  error,
  countLabel,
  summary,
  ctaLabel,
  ctaDisabled,
  busy,
  problem,
  onCreate,
  onBack,
  backLabel,
}: {
  error: string | null;
  countLabel: string;
  summary: string;
  ctaLabel: string;
  ctaDisabled: boolean;
  busy: boolean;
  problem: { message: string; action: string; onFix: () => void } | null;
  onCreate: () => void;
  onBack: () => void;
  backLabel: string;
}): ReactNode {
  return (
    <div className="flex flex-col gap-3">
      {error ? (
        <p role="alert" className="flex items-start gap-2 text-xs text-(--sp-danger)">
          <AlertTriangle aria-hidden className="mt-0.5 size-4 shrink-0" />
          <span>{error}</span>
        </p>
      ) : null}
      <div className="flex flex-col gap-0.5">
        <p className="text-sm font-semibold text-(--sp-ink-1)">{countLabel}</p>
        {summary ? <p className="text-xs text-(--sp-ink-3)">{summary}</p> : null}
      </div>
      {problem ? (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p role="status" className="min-w-0 flex-1 text-xs text-(--sp-warning)">{problem.message}</p>
          <Button type="button" variant="secondary" size="sm" onClick={problem.onFix}>
            {problem.action}
          </Button>
        </div>
      ) : null}
      <div className="flex flex-wrap items-center gap-2">
        <Button type="button" variant="secondary" onClick={onBack}>
          {backLabel}
        </Button>
        <div className="ml-auto flex flex-wrap items-center gap-2">
          <Button type="button" variant="primary" onClick={onCreate} disabled={ctaDisabled} loading={busy}>
            {ctaLabel}
          </Button>
        </div>
      </div>
    </div>
  );
}
