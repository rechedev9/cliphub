'use client';

import { useEffect, useSyncExternalStore, type ReactElement } from 'react';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { getDesktopSettingsBridge, type DesktopSettingsBridge } from '@/lib/desktop-settings';
import { BRAND_NAME } from '@/lib/product-name';
import { unseenReleaseNotes } from '@/lib/release-notes';
import {
  closeReleaseNotes,
  openReleaseNotes,
  releaseNotesSnapshot,
  serverReleaseNotesSnapshot,
  subscribeToReleaseNotes,
} from '@/lib/release-notes-state';

async function openUnseen(bridge: DesktopSettingsBridge): Promise<void> {
  const [info, telemetry] = await Promise.all([bridge.getAppInfo(), bridge.getTelemetry()]);
  if (telemetry.available && !telemetry.noticeAcknowledged) return;
  if (info.releaseNotesSeen === undefined) return;
  const unseen = unseenReleaseNotes(info.version, info.releaseNotesSeen);
  if (unseen.length > 0) openReleaseNotes(unseen);
}

function dismiss(): void {
  closeReleaseNotes();
  void getDesktopSettingsBridge()?.markReleaseNotesSeen?.().catch(() => undefined);
}

export function ReleaseNotesDialog(): ReactElement | null {
  const entries = useSyncExternalStore(subscribeToReleaseNotes, releaseNotesSnapshot, serverReleaseNotesSnapshot);

  useEffect(() => {
    const bridge = getDesktopSettingsBridge();
    if (bridge !== null) void openUnseen(bridge).catch(() => undefined);
  }, []);

  if (entries === null) return null;

  return (
    <Dialog open onOpenChange={(open) => (open ? undefined : dismiss())}>
      <DialogContent data-testid="release-notes-dialog" className="max-h-[calc(100dvh-2rem)] grid-rows-[auto_minmax(0,1fr)_auto] sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>Novedades de {BRAND_NAME}</DialogTitle>
          <DialogDescription>Esto es lo que trae la nueva versión.</DialogDescription>
        </DialogHeader>
        <div className="min-h-0 space-y-5 overflow-y-auto">
          {entries.map((entry) => (
            <section key={entry.version} aria-label={entry.version}>
              <h3 className="mb-3 text-meta font-medium tabular-nums text-fg-3">{entry.version}</h3>
              <ul className="space-y-3">
                {entry.items.map((item) => (
                  <li key={item.title} className="border-l-2 border-border-strong pl-3.5">
                    <p className="font-display text-label font-bold text-fg-1">{item.title}</p>
                    <p className="mt-0.5 text-body-sm text-fg-2">{item.detail}</p>
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>
        <DialogFooter>
          <Button type="button" onClick={dismiss}>
            Entendido
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
