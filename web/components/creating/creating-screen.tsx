'use client';

import { type ReactNode } from 'react';
import Link from 'next/link';
import { useVideos } from '@/lib/studio-query/use-videos';
import { PRODUCE_FORMAT, RESULTS_HREF } from '@/lib/clips/routes';
import { OUTPUT_TYPE, outputType } from '@/lib/clips/hub';
import { Button } from '@/components/ds/button';
import { CreatingProgress } from './creating-progress';
import { CreatingFailure } from './creating-failure';
import { CreatingReady } from './creating-ready';

export type CreatingScreenProps = { videoId: string; seriesId: string | null };

export function CreatingScreen({ videoId, seriesId }: CreatingScreenProps): ReactNode {
  const query = useVideos();
  const video = query.data?.find((entry) => entry.id === videoId);

  if (video === undefined) {
    if (query.isPending || query.isFetching) {
      return <p role="status" className="py-16 text-center text-sm text-(--sp-ink-2)">Cargando el vídeo…</p>;
    }
    return (
      <div className="mx-auto flex max-w-xl flex-col items-center gap-4 py-16 text-center">
        <h1 className="text-2xl font-semibold text-(--sp-ink-1)">
          {query.isError ? 'Studio no responde' : 'Este vídeo ya no está'}
        </h1>
        {query.isError ? (
          <Button type="button" variant="primary" onClick={() => void query.refetch()}>
            Reintentar
          </Button>
        ) : (
          <Button asChild variant="primary">
            <Link href={RESULTS_HREF}>Ir a Mis vídeos</Link>
          </Button>
        )}
      </div>
    );
  }

  const format = outputType(video) === OUTPUT_TYPE.full ? PRODUCE_FORMAT.full : PRODUCE_FORMAT.short;
  if (video.status === 'failed' || video.changePending) {
    return <CreatingFailure video={video} format={format} seriesId={seriesId} />;
  }
  if (video.status === 'ready' && video.downloadUrl) {
    return <CreatingReady key={video.id} video={video} format={format} seriesId={seriesId} />;
  }
  return <CreatingProgress key={video.id} video={video} videos={query.data ?? []} />;
}
