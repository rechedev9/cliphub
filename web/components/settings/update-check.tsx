'use client';

import type { ReactNode } from 'react';
import { RefreshCw } from 'lucide-react';
import { Button, FOCUS_RING } from '@/components/ui/button';
import { APP_UPDATE_STATE, appUpdateCheckOutcome, appUpdateNotice, type AppUpdateCheckOutcome } from '@/lib/app-update';
import { getDesktopUpdateBridge } from '@/lib/desktop-update';
import { useAppUpdateStatus } from '@/hooks/use-app-update-status';

const TONE_CLASS: Record<AppUpdateCheckOutcome['tone'], string> = {
  progress: 'text-fg-2',
  success: 'text-success',
  info: 'text-fg-1',
  error: 'text-destructive',
};

export function UpdateCheck(): ReactNode {
  const status = useAppUpdateStatus();
  const outcome = appUpdateCheckOutcome(status);
  const busy = outcome?.tone === 'progress';
  const unavailable = status.state === APP_UPDATE_STATE.unavailable;
  const notice = appUpdateNotice(status);

  return (
    <div className="flex flex-col items-start gap-2">
      <Button
        type="button"
        variant="outline-primary"
        size="sm"
        loading={status.state === APP_UPDATE_STATE.checking}
        loadingText="Comprobando…"
        disabled={busy || unavailable}
        data-testid="app-update-check"
        onClick={() => {
          void getDesktopUpdateBridge()?.check();
        }}
      >
        <RefreshCw aria-hidden />
        Buscar actualizaciones
      </Button>
      <p role="status" aria-live="polite" className={`text-body-sm ${outcome ? TONE_CLASS[outcome.tone] : ''}`}>
        {outcome?.text ?? ''}
      </p>
      {notice ? (
        <a href={notice.link} target="_blank" rel="noreferrer" className={`text-body-sm text-fg-1 underline decoration-fg-4 underline-offset-4 hover:decoration-fg-1 ${FOCUS_RING}`}>
          Descargar el instalador
        </a>
      ) : null}
    </div>
  );
}
