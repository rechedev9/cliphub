'use client';

import Link from 'next/link';
import { useEffect, useMemo, type ReactElement } from 'react';
import { ArrowRight, Clapperboard, Film } from 'lucide-react';
import type { Video } from '@/lib/api/types';
import { videoDisplayTitle, videoKind, type VideoKind } from '@/lib/clips/results';
import { DRAFTS_HREF, RESULTS_HREF, demoVisorEntryId, visorHref } from '@/lib/clips/routes';
import { prettyMapName, timeAgo } from '@/lib/format';
import { draftCards } from '@/lib/studio-query/draft-cards';
import { useMatches } from '@/lib/studio-query/use-demos';
import { useRecentDrafts } from '@/lib/studio-query/use-drafts';
import { useStreamJobs } from '@/lib/studio-query/use-streams';
import { useRecentVideos } from '@/lib/studio-query/use-videos';
import { MapCover } from '@/components/brand/map-cover';
import { Badge } from '@/components/ds/badge';
import { Button } from '@/components/ds/button';
import { MediaCard } from '@/components/ds/media-card';
import { SectionHeader } from '@/components/ds/section-header';

const VIDEO_KIND_LABEL: Record<VideoKind, string> = {
  short: 'Short',
  full: 'Demo completa',
  summary: 'Resumen',
  stream: 'Clip de stream',
};

type RecentCardItem = {
  readonly key: string;
  readonly sortAt: number;
  readonly title: string;
  readonly subtitle: string;
  readonly href: string;
  readonly posterUrl?: string;
  readonly map?: string;
  readonly kindLabel: string;
  readonly isDraft: boolean;
  readonly isStream: boolean;
};

function hasKnownMap(map: string | undefined): map is string {
  return map !== undefined && map.trim() !== '' && map !== 'Unknown';
}

function buildVideoCard(video: Video): RecentCardItem {
  const kind = videoKind(video);
  const isShort = kind === 'short';
  const title = videoDisplayTitle(video, video.targetName);
  const subtitleParts = [
    hasKnownMap(video.map) ? prettyMapName(video.map) : '',
    video.targetName?.trim() ?? '',
    video.createdAt > 0 ? timeAgo(video.createdAt) : '',
  ].filter(Boolean);

  return {
    key: `video:${video.id}`,
    sortAt: video.createdAt,
    title,
    subtitle: subtitleParts.join(' · ') || 'Vídeo terminado',
    href: isShort ? visorHref(demoVisorEntryId(video.id)) : RESULTS_HREF,
    posterUrl: video.thumbnailUrl,
    map: video.map,
    kindLabel: video.cinematic ? 'Cinemática' : VIDEO_KIND_LABEL[kind],
    isDraft: false,
    isStream: false,
  };
}

export function RecentItemsBand(): ReactElement | null {
  const videosQuery = useRecentVideos(12);
  const draftsQuery = useRecentDrafts(8);
  const matchesQuery = useMatches();
  const streamsQuery = useStreamJobs();
  const { pruneOrphans } = draftsQuery;

  const validDemoIds = useMemo(
    () => (matchesQuery.isSuccess ? new Set(matchesQuery.data.map((match) => match.id)) : null),
    [matchesQuery.isSuccess, matchesQuery.data],
  );
  const validStreamIds = useMemo(
    () => (streamsQuery.isSuccess ? new Set(streamsQuery.data.map((stream) => stream.id)) : null),
    [streamsQuery.isSuccess, streamsQuery.data],
  );

  useEffect(() => {
    if (validDemoIds === null || validStreamIds === null) return;
    pruneOrphans(validDemoIds, validStreamIds);
  }, [validDemoIds, validStreamIds, pruneOrphans]);

  const items = useMemo<RecentCardItem[]>(() => {
    const readyVideos = (videosQuery.data ?? [])
      .filter((video) => video.status === 'ready')
      .slice(0, 6)
      .map(buildVideoCard);
    const drafts = draftCards({ drafts: draftsQuery.data ?? [], matches: matchesQuery.data, streams: streamsQuery.data })
      .map((draft) => ({ ...draft, isStream: draft.kind === 'stream' }));

    return [...drafts, ...readyVideos].slice(0, 4);
  }, [draftsQuery.data, matchesQuery.data, streamsQuery.data, videosQuery.data]);

  if (items.length === 0) return null;

  return (
    <section aria-labelledby="inicio-recent-heading" className="flex flex-col gap-3">
      <div id="inicio-recent-heading">
        <SectionHeader
          title={items.some((item) => item.isDraft) ? 'Continúa donde lo dejaste' : 'Recientes'}
          actions={
            <Button asChild variant="ghost" size="sm">
              <Link href={items.every((item) => item.isDraft) ? DRAFTS_HREF : RESULTS_HREF}>
                Ver en Mis vídeos
                <ArrowRight aria-hidden className="size-3.5" />
              </Link>
            </Button>
          }
        />
      </div>

      <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 lg:grid-cols-4">
        {items.map((item) => (
          <MediaCard
            key={item.key}
            title={item.title}
            subtitle={item.subtitle}
            aspect="16:9"
            posterUrl={item.posterUrl}
            posterAlt={item.title}
            href={item.href}
            status={
              item.isDraft ? (
                <Badge tone="warning" dot className="bg-black/85 text-amber-200">
                  Borrador
                </Badge>
              ) : (
                <Badge tone="success" dot>
                  Listo
                </Badge>
              )
            }
            badge={<Badge tone="neutral">{item.kindLabel}</Badge>}
            fallback={
              item.map !== undefined ? (
                <MapCover map={item.map} />
              ) : (
                <div className="grid size-full place-items-center bg-(--sp-surface-shell) text-(--sp-ink-3)">
                  {item.isStream ? (
                    <Clapperboard aria-hidden className="size-6" />
                  ) : (
                    <Film aria-hidden className="size-6" />
                  )}
                </div>
              )
            }
          />
        ))}
      </div>
    </section>
  );
}
