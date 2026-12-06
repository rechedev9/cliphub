'use client';

import { useSyncExternalStore, type ReactElement } from 'react';
import { ArrowDownToLine, RefreshCw, TriangleAlert } from 'lucide-react';
import {
  APP_UPDATE_STATE,
  appUpdateAction,
  appUpdateLabel,
  appUpdateNotice,
  appUpdateTitle,
  appUpdateVisible,
  type AppUpdateStatus,
} from '@/lib/app-update';
import { getDesktopUpdateBridge } from '@/lib/desktop-update';
import { useAppUpdateStatus } from '@/hooks/use-app-update-status';
import {
  serverShellActivitySnapshot,
  shellActivitySnapshot,
  subscribeToShellActivity,
} from '@/lib/shell-activity';
import { Button, DS_FOCUS_RING } from '@/components/ds/button';
import { cn } from '@/lib/utils';

export function DesktopUpdateControl(): ReactElement | null {
  const status = useAppUpdateStatus();
  const activity = useSyncExternalStore(
    subscribeToShellActivity,
    shellActivitySnapshot,
    serverShellActivitySnapshot,
  );

  const notice = appUpdateNotice(status);
  if (notice !== null) {
    return (
      <div
        role="alert"
        title={notice.text}
        data-testid="app-update-notice"
        className="flex min-w-0 shrink items-center gap-2 text-xs text-(--sp-warning)"
      >
        <TriangleAlert aria-hidden className="size-3.5 shrink-0" />
        <span className="max-w-[28ch] truncate">{notice.text}</span>
        <a
          href={notice.link}
          target="_blank"
          rel="noreferrer"
          className={cn('shrink-0 font-medium underline underline-offset-4', DS_FOCUS_RING)}
        >
          Descargar el instalador
        </a>
      </div>
    );
  }

  if (!appUpdateVisible(status)) return null;

  const jobsBusy = activity.jobs.length > 0;
  const label = appUpdateLabel(status);
  if (label === null) return null;

  const action = appUpdateAction(status);
  const busy =
    status.state === APP_UPDATE_STATE.downloading
    || status.state === APP_UPDATE_STATE.installing
    || status.state === APP_UPDATE_STATE.checking;
  const blocked = status.state === APP_UPDATE_STATE.ready && jobsBusy;
  const title = appUpdateTitle(status, jobsBusy);

  return (
    <Button
      type="button"
      variant={buttonVariant(status.state)}
      size="sm"
      loading={busy}
      loadingText={label}
      disabled={blocked}
      title={title}
      aria-label={title}
      aria-live="polite"
      data-testid="app-update-control"
      onClick={() => {
        const bridge = getDesktopUpdateBridge();
        if (bridge === null || action === null || blocked) return;
        if (action === 'check') {
          void bridge.check();
          return;
        }
        void bridge.install();
      }}
    >
      <StatusIcon state={status.state} />
      <span>{label}</span>
    </Button>
  );
}

function buttonVariant(state: AppUpdateStatus['state']): 'primary' | 'secondary' | 'ghost' {
  if (state === APP_UPDATE_STATE.ready || state === APP_UPDATE_STATE.installing) return 'primary';
  if (state === APP_UPDATE_STATE.checking) return 'ghost';
  return 'secondary';
}

function StatusIcon({ state }: { state: AppUpdateStatus['state'] }): ReactElement {
  if (state === APP_UPDATE_STATE.error) return <TriangleAlert aria-hidden />;
  if (state === APP_UPDATE_STATE.ready) return <RefreshCw aria-hidden />;
  return <ArrowDownToLine aria-hidden />;
}
