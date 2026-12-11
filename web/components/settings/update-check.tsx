'use client';

import type { ReactNode } from 'react';
import { RefreshCw } from 'lucide-react';
import { APP_UPDATE_STATE, appUpdateCheckOutcome, appUpdateNotice, type AppUpdateCheckOutcome } from '@/lib/app-update';
import { getDesktopUpdateBridge } from '@/lib/desktop-update';
import { useAppUpdateStatus } from '@/hooks/use-app-update-status';
import { Button, DS_FOCUS_RING } from '@/components/ds/button';
import { cn } from '@/lib/utils';

const TONE_CLASS: Record<AppUpdateCheckOutcome['tone'], string> = {
  progress: 'text-(--sp-ink-2)',
  success: 'text-(--sp-success)',
  info: 'text-(--sp-ink-1)',
  error: 'text-(--sp-danger)',
};

export function UpdateCheck(): ReactNode {
  const status = useAppUpdateStatus();
  const outcome = appUpdateCheckOutcome(status);
  const busy = outcome?.tone === 'progress';
  const unavailable = status.state === APP_UPDATE_STATE.unavailable || status.state === APP_UPDATE_STATE.store;
  const notice = appUpdateNotice(status);

  return (
    <div className="flex flex-col items-start gap-2">
      <Button
        type="button"
        variant="secondary"
        size="sm"
        loading={status.state === APP_UPDATE_STATE.checking}
        loadingText="Comprobando…"
        disabled={busy || unavailable}
        data-testid="app-update-check"
        onClick={() => {
          void getDesktopUpdateBridge()?.check();
        }}
      >
        <RefreshCw aria-hidden className="size-3.5" />
        Buscar actualizaciones
      </Button>
      {outcome ? (
        <p role="status" aria-live="polite" className={cn('text-[13px]', TONE_CLASS[outcome.tone])}>
          {outcome.text}
        </p>
      ) : null}
      {notice ? (
        <a
          href={notice.link}
          target="_blank"
          rel="noreferrer"
          className={cn(
            'text-[13px] font-medium text-(--sp-ink-1) underline decoration-(--sp-hairline-strong) underline-offset-4 hover:decoration-white',
            DS_FOCUS_RING,
          )}
        >
          Descargar el instalador
        </a>
      ) : null}
    </div>
  );
}
