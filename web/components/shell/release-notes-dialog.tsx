'use client';

import Link from 'next/link';
import { useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactElement } from 'react';
import { ArrowUpRight, CircleHelp } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import {
  appTourSnapshot,
  openAppTour,
  serverAppTourSnapshot,
  subscribeToAppTour,
} from '@/lib/app-tour-state';
import { getDesktopSettingsBridge } from '@/lib/desktop-settings';
import { currentEdition } from '@/lib/edition-routes';
import {
  RELEASE_NOTES_TITLE,
  findReleaseNote,
  releaseNoteCategoryLabel,
  releaseNotesForEdition,
  type ReleaseNoteCategory,
  type ReleaseNoteEntry,
} from '@/lib/release-notes';
import {
  closeReleaseNotes,
  markReleaseVersionSeen,
  openReleaseNotes,
  readSeenReleaseVersion,
  releaseNotesSnapshot,
  selectReleaseNotesVersion,
  serverReleaseNotesSnapshot,
  shouldAutoOpenReleaseNotes,
  subscribeToReleaseNotes,
} from '@/lib/release-notes-state';
import { cn } from '@/lib/utils';

function browserStorage(): Storage | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

function categoryBadgeVariant(category: ReleaseNoteCategory): 'default' | 'secondary' | 'success' {
  if (category === 'new') return 'default';
  if (category === 'fixed') return 'success';
  return 'secondary';
}

export function ReleaseNotesDialog(): ReactElement | null {
  const state = useSyncExternalStore(
    subscribeToReleaseNotes,
    releaseNotesSnapshot,
    serverReleaseNotesSnapshot,
  );
  const tourState = useSyncExternalStore(
    subscribeToAppTour,
    appTourSnapshot,
    serverAppTourSnapshot,
  );
  const entries = useMemo(() => releaseNotesForEdition(currentEdition()), []);
  const [runningVersion, setRunningVersion] = useState<string | null>(null);
  const autoOpenChecked = useRef(false);

  useEffect(() => {
    const bridge = getDesktopSettingsBridge();
    if (bridge === null) return;
    let cancelled = false;
    void bridge
      .getAppInfo()
      .then((info) => {
        if (!cancelled && typeof info.version === 'string') {
          const normalized = info.version.trim().replace(/^v/i, '');
          if (normalized !== '') {
            setRunningVersion(normalized);
          }
        }
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (autoOpenChecked.current) return;
    if (tourState.telemetryNotice !== 'settled' || runningVersion === null) return;
    autoOpenChecked.current = true;
    const autoOpen = shouldAutoOpenReleaseNotes({
      desktop: true,
      telemetryNotice: tourState.telemetryNotice,
      currentVersion: runningVersion,
      seen: readSeenReleaseVersion(browserStorage()),
      entry: findReleaseNote(runningVersion, entries),
    });
    if (autoOpen) openReleaseNotes(runningVersion);
  }, [tourState.telemetryNotice, runningVersion, entries]);

  if (entries.length === 0) return null;

  const preferredVersion = state.version ?? runningVersion;
  const selected =
    (preferredVersion !== null && preferredVersion !== '' ? findReleaseNote(preferredVersion, entries) : null) ??
    entries[0];

  if (selected === undefined) return null;

  const close = (): void => {
    if (runningVersion !== null) {
      markReleaseVersionSeen(browserStorage(), runningVersion);
    }
    closeReleaseNotes();
  };

  const openGuide = (): void => {
    close();
    openAppTour(0);
  };

  return (
    <Dialog open={state.open} onOpenChange={(open) => (open ? openReleaseNotes(selected.version) : close())}>
      <DialogContent
        data-testid="release-notes-dialog"
        aria-describedby="release-notes-summary"
        className="max-h-[calc(100dvh-2rem)] gap-0 overflow-hidden p-0 sm:max-w-3xl"
      >
        <div className="grid min-h-0 md:grid-cols-[200px_minmax(0,1fr)]">
          <nav
            aria-label="Versiones"
            className="hidden border-r border-border bg-surface-3 py-5 md:block"
          >
            <DialogTitle className="px-5 pb-4 text-meta font-medium text-fg-3">
              {RELEASE_NOTES_TITLE}
            </DialogTitle>
            <ol className="flex flex-col">
              {entries.map((entry) => {
                const isSelected = entry.version === selected.version;
                const isCurrent = runningVersion === entry.version;
                return (
                  <li key={entry.version}>
                    <button
                      type="button"
                      aria-current={isSelected ? 'true' : undefined}
                      onClick={() => selectReleaseNotesVersion(entry.version)}
                      className={cn(
                        'flex min-h-11 w-full flex-col gap-0.5 px-5 py-2 text-left transition-colors duration-(--dur-fast)',
                        'focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring',
                        isSelected ? 'bg-surface-4 text-fg-1' : 'text-fg-2 hover:bg-surface-4 hover:text-fg-1',
                      )}
                    >
                      <span className="flex items-center gap-2 text-body-sm font-medium tabular-nums">
                        <span>v{entry.version}</span>
                        {isCurrent ? (
                          <Badge variant="default" className="px-1.5 py-0 text-[10px]">
                            Actual
                          </Badge>
                        ) : null}
                      </span>
                      <span className="text-meta tabular-nums text-fg-3">{entry.date}</span>
                    </button>
                  </li>
                );
              })}
            </ol>
          </nav>

          <ReleaseNotesPanel
            entries={entries}
            selected={selected}
            runningVersion={runningVersion}
            onSelectVersion={selectReleaseNotesVersion}
            onOpenGuide={openGuide}
            onClose={close}
          />
        </div>
      </DialogContent>
    </Dialog>
  );
}

function ReleaseNotesPanel({
  entries,
  selected,
  runningVersion,
  onSelectVersion,
  onOpenGuide,
  onClose,
}: {
  entries: readonly ReleaseNoteEntry[];
  selected: ReleaseNoteEntry;
  runningVersion: string | null;
  onSelectVersion: (version: string) => void;
  onOpenGuide: () => void;
  onClose: () => void;
}): ReactElement {
  const isCurrent = runningVersion === selected.version;

  return (
    <div className="flex max-h-[calc(100dvh-2rem)] min-h-0 flex-col md:max-h-[min(640px,calc(100dvh-2rem))]">
      <div className="min-h-0 flex-1 overflow-y-auto px-6 pt-6 pb-5 md:px-8 md:pt-8">
        <p className="mb-3 text-meta font-medium text-fg-3 md:hidden">{RELEASE_NOTES_TITLE}</p>

        {entries.length > 1 ? (
          <div className="mb-4 flex flex-wrap gap-1.5 md:hidden" role="tablist" aria-label="Versiones">
            {entries.map((entry) => {
              const active = entry.version === selected.version;
              return (
                <button
                  key={entry.version}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => onSelectVersion(entry.version)}
                  className={cn(
                    'rounded-md border px-2.5 py-1 text-meta font-medium tabular-nums transition-colors duration-(--dur-fast)',
                    active
                      ? 'border-primary/60 bg-primary/12 text-primary'
                      : 'border-border bg-surface-3 text-fg-2 hover:text-fg-1',
                  )}
                >
                  v{entry.version}
                </button>
              );
            })}
          </div>
        ) : null}

        <div aria-live="polite">
          <div className="flex flex-wrap items-center gap-2 pr-8">
            <Badge variant="outline" className="tabular-nums">
              v{selected.version}
            </Badge>
            {isCurrent ? <Badge variant="default">Actual</Badge> : null}
            <span className="text-meta tabular-nums text-fg-3">{selected.date}</span>
          </div>

          <h3 className="mt-2.5 pr-8 font-display text-title font-bold text-fg-1">
            {selected.headline}
          </h3>

          <DialogDescription
            id="release-notes-summary"
            className={selected.summary ? 'mt-2 text-body text-fg-2' : 'sr-only'}
          >
            {selected.summary ?? `${RELEASE_NOTES_TITLE} · v${selected.version}`}
          </DialogDescription>

          <ul className="mt-5 flex flex-col gap-3.5">
            {selected.items.map((item) => (
              <li
                key={`${item.category}-${item.title}`}
                className="border-l-2 border-border-strong pl-3.5"
              >
                <div className="flex flex-wrap items-center gap-2">
                  <Badge variant={categoryBadgeVariant(item.category)}>
                    {releaseNoteCategoryLabel(item.category)}
                  </Badge>
                  <span className="font-display text-label font-bold text-fg-1">{item.title}</span>
                </div>
                <p className="mt-1 text-body-sm text-fg-2">{item.detail}</p>
                {item.link === undefined ? null : (
                  <Button asChild variant="outline-primary" size="sm" className="mt-2.5">
                    <Link href={item.link.href} onClick={onClose}>
                      {item.link.label}
                      <ArrowUpRight aria-hidden />
                    </Link>
                  </Button>
                )}
              </li>
            ))}
          </ul>
        </div>
      </div>

      <div className="flex shrink-0 items-center justify-between gap-2 border-t border-border px-6 py-3.5 md:px-8">
        <Button type="button" variant="ghost" size="sm" className="text-fg-2 hover:text-fg-1" onClick={onOpenGuide}>
          <CircleHelp aria-hidden />
          Abrir guía
        </Button>
        <Button type="button" size="sm" onClick={onClose}>
          Entendido
        </Button>
      </div>
    </div>
  );
}
