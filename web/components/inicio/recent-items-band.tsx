'use client';

import Link from 'next/link';
import { useEffect, useMemo, type ReactElement } from 'react';
import { ArrowRight, Clapperboard, Film, Sparkles } from 'lucide-react';
import { demoPlaybackItem } from '@/lib/api/playback';
import type { Match, Video } from '@/lib/api/types';
import type { StreamJob } from '@/lib/api/streams';
import { videoDisplayTitle, videoKind, type VideoKind } from '@/lib/clips/results';
import { FACEIT_PLAYERS_HREF, RESULTS_HREF, SHORTS_HREF, demoVisorEntryId, visorHref } from '@/lib/clips/routes';
import { prettyMapName, timeAgo } from '@/lib/format';
import { streamTitle } from '@/lib/streams/title';
import type { DraftKind, StudioDraftEntry } from '@/lib/studio-query/drafts';
import { useMatches } from '@/lib/studio-query/use-demos';
import { useRecentDrafts } from '@/lib/studio-query/use-drafts';
import { useStreamJobs } from '@/lib/studio-query/use-streams';
import { useRecentVideos } from '@/lib/studio-query/use-videos';
import { MapCover } from '@/components/brand/map-cover';
import { useStudioActivity } from '@/components/providers/studio-activity-provider';
import { Badge } from '@/components/ds/badge';
import { Button } from '@/components/ds/button';
import { EmptyState } from '@/components/ds/empty-state';
import { MediaCard } from '@/components/ds/media-card';
import { SectionHeader } from '@/components/ds/section-header';
import { Surface } from '@/components/ds/surface';

const VIDEO_KIND_LABEL: Record<VideoKind, string> = {
  short: 'Short',
  full: 'Demo completa',
  summary: 'Resumen',
  stream: 'Clip de stream',
};

const DRAFT_KIND_LABEL: Record<DraftKind, string> = {
  short: 'Short',
  summary: 'Resumen',
  'full-demo': 'Demo completa',
  stream: 'Clips de stream',
};

const ONBOARDING_STEPS = [
  { step: '01', title: 'Suelta una demo o pega un enlace', detail: 'Admite .dem, .zip, .rar, .mp4, Twitch, YouTube, Kick y códigos CSGO-.' },
  { step: '02', title: 'Elige jugador o momentos', detail: 'Prepara jugadas para Short 9:16 o configura tu Demo completa en 16:9.' },
  { step: '03', title: 'Graba y revisa en Mis vídeos', detail: 'Revisa el resultado en el Visor y prepara la publicación.' },
] as const;

type RecentCardItem = {
  readonly key: string;
  readonly sortAt: number;
  readonly title: string;
  readonly subtitle: string;
  readonly href: string;
  readonly posterUrl?: string;
  readonly videoUrl?: string;
  readonly map?: string;
  readonly kindLabel: string;
  readonly isDraft: boolean;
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
    videoUrl: demoPlaybackItem(video)?.playbackUrl,
    map: video.map,
    kindLabel: VIDEO_KIND_LABEL[kind],
    isDraft: false,
  };
}

function buildDraftCard(
  draft: StudioDraftEntry,
  matchesById: ReadonlyMap<string, Match>,
  streamsById: ReadonlyMap<string, StreamJob>,
): RecentCardItem {
  if (draft.kind === 'stream') {
    const stream = streamsById.get(draft.id);
    return {
      key: `draft:${draft.storageKey}`,
      sortAt: draft.savedAt ?? 0,
      title: stream ? streamTitle(stream) : 'Borrador de stream',
      subtitle: draft.savedAt !== null ? `Borrador guardado ${timeAgo(draft.savedAt)}` : 'Borrador listo para retomar',
      href: draft.href,
      kindLabel: DRAFT_KIND_LABEL[draft.kind],
      isDraft: true,
    };
  }

  const match = matchesById.get(draft.id);
  const mapLabel = match && hasKnownMap(match.map) ? prettyMapName(match.map) : '';
  const title = match
    ? [mapLabel || 'Demo', match.player?.trim() ?? ''].filter(Boolean).join(' · ')
    : 'Borrador de demo';

  return {
    key: `draft:${draft.storageKey}`,
    sortAt: draft.savedAt ?? 0,
    title,
    subtitle: draft.savedAt !== null ? `Borrador guardado ${timeAgo(draft.savedAt)}` : 'Borrador listo para retomar',
    href: draft.href,
    posterUrl: match?.thumbnailUrl,
    map: match?.map,
    kindLabel: DRAFT_KIND_LABEL[draft.kind],
    isDraft: true,
  };
}

export function RecentItemsBand(): ReactElement | null {
  const activity = useStudioActivity();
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
    const matchesById = new Map((matchesQuery.data ?? []).map((match) => [match.id, match]));
    const streamsById = new Map((streamsQuery.data ?? []).map((stream) => [stream.id, stream]));
    const readyVideos = (videosQuery.data ?? [])
      .filter((video) => video.status === 'ready')
      .slice(0, 6)
      .map(buildVideoCard);
    const drafts = (draftsQuery.data ?? []).map((draft) => buildDraftCard(draft, matchesById, streamsById));

    return [...readyVideos, ...drafts].sort((a, b) => b.sortAt - a.sortAt).slice(0, 8);
  }, [draftsQuery.data, matchesQuery.data, streamsQuery.data, videosQuery.data]);

  const loadingInitial = videosQuery.isLoading && draftsQuery.isLoading;
  if (loadingInitial) {
    return (
      <section aria-label="Cargando recientes" className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Surface level="z2" className="h-44 animate-pulse" />
        <Surface level="z2" className="h-44 animate-pulse" />
      </section>
    );
  }

  if (items.length === 0) {
    if (activity.jobs.length > 0) return null;
    return (
      <section aria-labelledby="inicio-onboarding-heading" className="flex flex-col gap-3">
        <div id="inicio-onboarding-heading">
          <EmptyState
            icon={<Sparkles />}
            title="Tu mesa de montaje está lista"
            description="Suelta una demo .dem en cualquiera de los formatos de arriba o pega un enlace de directo para empezar tu primer vídeo."
            action={
              <Button asChild variant="primary" size="md">
                <Link href={SHORTS_HREF}>
                  Crear primer Short
                  <ArrowRight aria-hidden className="size-4" />
                </Link>
              </Button>
            }
            secondaryAction={
              <Button asChild variant="secondary" size="md">
                <Link href={FACEIT_PLAYERS_HREF}>Buscar demos en FACEIT</Link>
              </Button>
            }
          />
        </div>

        <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
          {ONBOARDING_STEPS.map((item) => (
            <Surface key={item.step} level="z2" className="flex flex-col gap-1.5 p-4">
              <div className="flex items-center gap-2">
                <span className="font-mono text-xs text-(--sp-ink-3) tabular-nums">{item.step}</span>
                <h3 className="text-[13px] font-semibold text-(--sp-ink-1)">{item.title}</h3>
              </div>
              <p className="text-xs leading-relaxed text-(--sp-ink-2)">{item.detail}</p>
            </Surface>
          ))}
        </div>
      </section>
    );
  }

  return (
    <section aria-labelledby="inicio-recent-heading" className="flex flex-col gap-3">
      <div id="inicio-recent-heading">
        <SectionHeader
          title="Recientes"
          count={items.length}
          description="Últimos vídeos terminados y borradores listos para retomar."
          actions={
            <Button asChild variant="ghost" size="sm">
              <Link href={RESULTS_HREF}>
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
            videoUrl={item.videoUrl}
            posterAlt={item.title}
            href={item.href}
            status={
              item.isDraft ? (
                <Badge tone="warning" dot>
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
                  {item.kindLabel === 'Clips de stream' ? (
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
