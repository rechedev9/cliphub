import { DraftActions } from './draft-actions';
import Link from 'next/link';
import { ArrowRight, Clapperboard, Film } from 'lucide-react';
import type { ReactElement } from 'react';
import { DRAFTS_HREF, RESULTS_HREF } from '@/lib/clips/routes';
import type { DraftCard } from '@/lib/studio-query/draft-cards';
import { MapCover } from '@/components/brand/map-cover';
import { VideoPoster } from '@/components/videos/video-poster';
import { Button, DS_FOCUS_RING } from '@/components/ds/button';
import { SectionHeader } from '@/components/ds/section-header';
import { Surface } from '@/components/ds/surface';
import { cn } from '@/lib/utils';

const PREVIEW_COUNT = 3;

export function DraftShelf({ items, expanded }: { items: readonly DraftCard[]; expanded: boolean }): ReactElement | null {
  if (items.length === 0) return null;
  const showAll = expanded || items.length <= PREVIEW_COUNT;
  return (
    <section aria-labelledby="video-drafts" className="flex flex-col gap-3">
      <SectionHeader
        title="Borradores"
        titleId="video-drafts"
        count={items.length}
        actions={items.length > PREVIEW_COUNT ? (
          <Button asChild size="sm" variant="ghost">
            <Link href={expanded ? RESULTS_HREF : DRAFTS_HREF} scroll={false}>
              {expanded ? 'Ver menos' : 'Ver todos'}
            </Link>
          </Button>
        ) : undefined}
      />
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
        {(showAll ? items : items.slice(0, PREVIEW_COUNT)).map((item) => {
          const Icon = item.videoUrl ? Clapperboard : Film;
          return (
            <Surface key={item.key} level="z2" className="flex items-center pr-2" interactive>
              <Link href={item.href} className={cn('group flex min-w-0 flex-1 items-center gap-3 p-2.5', DS_FOCUS_RING)}>
                <span className="grid h-14 w-20 shrink-0 place-items-center overflow-hidden rounded-[var(--sp-radius-control)] bg-(--sp-canvas)">
                  <VideoPoster
                    posterUrl={item.posterUrl}
                    videoUrl={item.videoUrl}
                    fallback={item.map ? <MapCover map={item.map} /> : <Icon aria-hidden className="size-5 text-(--sp-ink-3)" />}
                  />
                </span>
                <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                  <span className="text-xs font-medium text-(--sp-brand-pulse)">{item.kindLabel}</span>
                  <span className="truncate text-[13px] font-semibold" title={item.title}>{item.title}</span>
                  <span className="truncate text-xs text-(--sp-ink-2)">{item.subtitle}</span>
                </span>
                <span className="sr-only">Retomar borrador</span>
                <ArrowRight aria-hidden className="mr-1 size-4 shrink-0 text-(--sp-ink-3) group-hover:text-(--sp-ink-1)" />
              </Link>
              <DraftActions item={item} />
            </Surface>
          );
        })}
      </div>
    </section>
  );
}
