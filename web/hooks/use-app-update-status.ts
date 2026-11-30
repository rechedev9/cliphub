'use client';

import { useEffect, useState } from 'react';
import { APP_UPDATE_STATE, parseAppUpdateStatus, type AppUpdateStatus } from '@/lib/app-update';
import { getDesktopUpdateBridge } from '@/lib/desktop-update';

const IDLE: AppUpdateStatus = { state: APP_UPDATE_STATE.idle };
const UNAVAILABLE: AppUpdateStatus = { state: APP_UPDATE_STATE.unavailable };

export function useAppUpdateStatus(): AppUpdateStatus {
  const [status, setStatus] = useState<AppUpdateStatus>(IDLE);

  useEffect(() => {
    const bridge = getDesktopUpdateBridge();
    if (bridge === null) {
      setStatus(UNAVAILABLE);
      return undefined;
    }
    let cancelled = false;
    void bridge.getStatus().then((value) => {
      const next = parseAppUpdateStatus(value);
      if (!cancelled && next !== null) setStatus(next);
    }).catch(() => undefined);
    const stop = bridge.onStatus((value) => {
      const next = parseAppUpdateStatus(value);
      if (next !== null) setStatus(next);
    });
    return () => {
      cancelled = true;
      stop();
    };
  }, []);

  return status;
}
