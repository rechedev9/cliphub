import { MapIcon } from 'lucide-react';
import { memo, type ReactNode } from 'react';
import { CoverImage } from '@/components/ds/cover-image';
import { mapCoverUrl } from '@/lib/api/game-assets';
import { cn } from '@/lib/utils';

export type MapCoverProps = {
  map: string;
  className?: string;
  imageClassName?: string;
};

export const MapCover = memo(function MapCover({ map, className, imageClassName }: MapCoverProps): ReactNode {
  return (
    <span aria-hidden className={cn('relative grid size-full place-items-center overflow-hidden bg-(--sp-canvas)', className)}>
      <CoverImage
        src={mapCoverUrl(map)}
        className={cn('absolute inset-0', imageClassName)}
        fallback={<MapIcon className="size-1/2 max-h-10 max-w-10 text-(--sp-ink-3)" />}
      />
    </span>
  );
});
