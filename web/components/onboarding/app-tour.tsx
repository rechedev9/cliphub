'use client';

import Link from 'next/link';
import { useSyncExternalStore, type ReactElement } from 'react';
import { ArrowLeft, ArrowRight, ArrowUpRight, Check } from 'lucide-react';
import { TOUR_TITLE, tourChaptersFor, type TourChapter } from '@/lib/app-tour';
import {
  appTourSnapshot,
  closeAppTour,
  openAppTour,
  serverAppTourSnapshot,
  setAppTourChapter,
  subscribeToAppTour,
} from '@/lib/app-tour-state';
import { currentEdition } from '@/lib/edition-routes';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog';

const CHAPTERS = tourChaptersFor(currentEdition());
const LAST = CHAPTERS.length - 1;

export function AppTour(): ReactElement {
  const state = useSyncExternalStore(subscribeToAppTour, appTourSnapshot, serverAppTourSnapshot);
  const index = Math.min(Math.max(state.chapter, 0), LAST);
  const chapter = CHAPTERS[index];

  return (
    <Dialog open={state.open} onOpenChange={(open) => (open ? openAppTour(index) : closeAppTour())}>
      <DialogContent
        data-testid="app-tour"
        aria-describedby={undefined}
        className="max-h-[calc(100dvh-2rem)] gap-0 overflow-hidden p-0 sm:max-w-4xl"
      >
        <div className="grid min-h-0 md:grid-cols-[232px_minmax(0,1fr)]">
          <nav
            aria-label="Capítulos de la guía"
            className="hidden border-r border-border bg-surface-3 py-5 md:block"
          >
            <DialogTitle className="px-5 pb-4 text-meta font-medium text-fg-3">
              {TOUR_TITLE}
            </DialogTitle>
            <ol className="flex flex-col">
              {CHAPTERS.map((entry, i) => (
                <li key={entry.id}>
                  <button
                    type="button"
                    aria-current={i === index ? 'step' : undefined}
                    onClick={() => setAppTourChapter(i)}
                    className={cn(
                      'flex min-h-10 w-full items-center gap-3 px-5 py-2 text-left text-body-sm transition-colors duration-(--dur-fast)',
                      'focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring',
                      i === index ? 'bg-surface-4 text-fg-1' : 'text-fg-2 hover:bg-surface-4 hover:text-fg-1',
                    )}
                  >
                    <span
                      aria-hidden
                      className={cn('w-6 shrink-0 text-meta tabular-nums', i === index ? 'text-fg-1' : 'text-fg-3')}
                    >
                      {i < index ? <Check className="size-3.5" /> : String(i + 1).padStart(2, '0')}
                    </span>
                    <span className="min-w-0 truncate">{entry.label}</span>
                  </button>
                </li>
              ))}
            </ol>
          </nav>

          <ChapterPanel chapter={chapter} index={index} last={LAST} onClose={closeAppTour} />
        </div>
      </DialogContent>
    </Dialog>
  );
}

function ChapterPanel({
  chapter,
  index,
  last,
  onClose,
}: {
  chapter: TourChapter;
  index: number;
  last: number;
  onClose: () => void;
}): ReactElement {
  return (
    <div className="flex max-h-[calc(100dvh-2rem)] min-h-0 flex-col md:max-h-[min(640px,calc(100dvh-2rem))]">
      <div key={chapter.id} className="min-h-0 flex-1 overflow-y-auto px-6 pt-6 pb-5 md:px-8 md:pt-8">
        {/* Below md the chapter rail is hidden, so the dialog title moves here. */}
        <p className="mb-3 text-meta font-medium text-fg-3 md:hidden">{TOUR_TITLE}</p>
        <div aria-live="polite">
          {/* The rail names the chapter on a wide dialog; only a narrow one needs it here. */}
          <p className="mb-2 text-meta font-medium text-fg-2 md:hidden">{chapter.label}</p>
          <h3 className="pr-8 font-display text-title font-bold text-fg-1">{chapter.title}</h3>
          <ChapterBody chapter={chapter} />
          {chapter.link === undefined ? null : (
            <Button asChild variant="outline-primary" size="sm" className="mt-6">
              <Link href={chapter.link.href} onClick={onClose}>
                {chapter.link.label}
                <ArrowUpRight aria-hidden />
              </Link>
            </Button>
          )}
        </div>
      </div>

      <div className="flex shrink-0 items-center gap-2 border-t border-border px-6 py-3.5 md:px-8">
        <span className="mr-auto text-meta tabular-nums text-fg-3" aria-label={`Paso ${index + 1} de ${last + 1}`}>
          {String(index + 1).padStart(2, '0')} / {String(last + 1).padStart(2, '0')}
        </span>
        {index > 0 ? (
          <Button type="button" variant="ghost" size="sm" onClick={() => setAppTourChapter(index - 1)}>
            <ArrowLeft aria-hidden />
            Anterior
          </Button>
        ) : null}
        {index < last ? (
          <Button type="button" size="sm" onClick={() => setAppTourChapter(index + 1)}>
            Siguiente
            <ArrowRight aria-hidden />
          </Button>
        ) : (
          <Button type="button" size="sm" onClick={onClose}>
            Cerrar
          </Button>
        )}
      </div>
    </div>
  );
}

function ChapterBody({ chapter }: { chapter: TourChapter }): ReactElement {
  if ('pictures' in chapter) {
    return (
      <ol className="mt-5 flex flex-col gap-3">
        {chapter.pictures.map((picture, i) => (
          <li key={picture.src} className="grid items-center gap-3 sm:grid-cols-[minmax(0,220px)_minmax(0,1fr)]">
            <img
              src={picture.src}
              alt={picture.alt}
              width={640}
              height={360}
              className="aspect-video w-full rounded-lg border border-border bg-surface-3 object-contain"
            />
            <p className="flex items-baseline gap-2 text-body-sm text-fg-1">
              <span aria-hidden className="tabular-nums text-fg-3">{i + 1}</span>
              {picture.caption}
            </p>
          </li>
        ))}
      </ol>
    );
  }
  return (
    <>
      <p className="mt-2 text-body text-fg-2">{chapter.lead}</p>
      <dl className="mt-5 flex flex-col gap-3.5">
        {chapter.points.map((point) => (
          <div key={point.term} className="border-l-2 border-border-strong pl-3.5">
            <dt className="font-display text-label font-bold text-fg-1">{point.term}</dt>
            <dd className="mt-0.5 text-body-sm text-fg-2">{point.text}</dd>
          </div>
        ))}
      </dl>
    </>
  );
}
