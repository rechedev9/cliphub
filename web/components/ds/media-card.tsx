import Link from 'next/link';
import type { ReactElement, ReactNode } from 'react';
import { cn } from '@/lib/utils';
import { VideoPoster } from '@/components/videos/video-poster';
import { DS_FOCUS_RING } from './button';
import { Surface } from './surface';

export type MediaCardAspect = '16:9' | '9:16' | '1:1';

const ASPECT_CLASS: Record<MediaCardAspect, string> = {
  '16:9': 'aspect-video',
  '9:16': 'aspect-[9/16]',
  '1:1': 'aspect-square',
};

const CAPPED_ASPECT_CLASS: Record<MediaCardAspect, string> = {
  '16:9': 'aspect-video',
  '9:16': 'aspect-[9/16] max-h-[21rem]',
  '1:1': 'aspect-square',
};

export type MediaCardProps = {
  title: string;
  subtitle?: ReactNode;
  posterUrl?: string | null;
  posterAlt?: string;
  videoUrl?: string | undefined;
  fallback?: ReactNode;
  aspect?: MediaCardAspect;
  capHeight?: boolean;
  status?: ReactNode;
  badge?: ReactNode;
  duration?: string;
  actions?: ReactNode;
  footer?: ReactNode;
  selected?: boolean;
  href?: string;
  onClick?: () => void;
  className?: string;
};

export function MediaCard({
  title,
  subtitle,
  posterUrl,
  posterAlt,
  videoUrl,
  fallback,
  aspect = '16:9',
  capHeight = true,
  status,
  badge,
  duration,
  actions,
  footer,
  selected = false,
  href,
  onClick,
  className,
}: MediaCardProps): ReactElement {
  const interactive = href !== undefined || onClick !== undefined;

  let trigger: ReactElement | null = null;
  if (href !== undefined) {
    trigger = (
      <Link
        href={href}
        aria-label={title}
        className={cn('absolute inset-0 z-10 rounded-[inherit]', DS_FOCUS_RING)}
      >
        <span className="sr-only">{title}</span>
      </Link>
    );
  } else if (onClick !== undefined) {
    trigger = (
      <button
        type="button"
        onClick={onClick}
        aria-label={title}
        className={cn('absolute inset-0 z-10 rounded-[inherit] text-left', DS_FOCUS_RING)}
      >
        <span className="sr-only">{title}</span>
      </button>
    );
  }

  return (
    <Surface
      level="z2"
      interactive={interactive}
      data-slot="ds-media-card"
      data-selected={selected ? 'true' : undefined}
      className={cn(
        'group/media relative flex flex-col overflow-hidden',
        selected && 'border-white/40 ring-1 ring-white/25',
        className,
      )}
    >
      {trigger}

      <div
        className={cn(
          'relative w-full overflow-hidden rounded-t-[calc(var(--sp-radius-card)-1px)] bg-(--sp-canvas)',
          capHeight ? CAPPED_ASPECT_CLASS[aspect] : ASPECT_CLASS[aspect],
        )}
      >
        <VideoPoster
          posterUrl={posterUrl ?? undefined}
          videoUrl={videoUrl}
          alt={posterAlt ?? title}
          fallback={videoUrl ? fallback : <div className="grid size-full place-items-center">{fallback}</div>}
        />

        <span
          aria-hidden
          className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black/75 via-transparent to-black/20"
        />

        {status ? (
          <div className="pointer-events-none absolute top-2.5 left-2.5 z-20 flex items-center gap-1.5">
            {status}
          </div>
        ) : null}
        {badge ? (
          <div className="pointer-events-none absolute top-2.5 right-2.5 z-20 flex items-center gap-1.5">
            {badge}
          </div>
        ) : null}
        {duration ? (
          <span className="pointer-events-none absolute right-2.5 bottom-2.5 z-20 rounded-[var(--sp-radius-control)] border border-(--sp-hairline-strong) bg-black/80 px-1.5 py-0.5 font-mono text-xs text-(--sp-ink-1) tabular-nums">
            {duration}
          </span>
        ) : null}

        {actions ? (
          <div
            className={cn(
              'pointer-events-none absolute inset-0 z-20 flex items-center justify-center gap-2 bg-black/70 opacity-0',
              'transition-opacity duration-150 ease-out',
              'group-hover/media:opacity-100 group-hover/media:[&>*]:pointer-events-auto',
              'group-focus-within/media:opacity-100 group-focus-within/media:[&>*]:pointer-events-auto',
              '[@media(hover:none)]:opacity-100 [@media(hover:none)]:[&>*]:pointer-events-auto',
            )}
          >
            {actions}
          </div>
        ) : null}
      </div>

      <div className="flex min-w-0 flex-1 flex-col gap-1 px-3.5 py-3">
        <div className="flex min-w-0 items-start justify-between gap-2">
          <h3 className="truncate text-[13px] font-semibold text-(--sp-ink-1)">{title}</h3>
        </div>
        {subtitle ? <div className="truncate text-xs text-(--sp-ink-2)">{subtitle}</div> : null}
        {footer ? (
          <div className="relative z-20 mt-1.5 flex items-center justify-between gap-2 border-t border-(--sp-hairline) pt-1.5">
            {footer}
          </div>
        ) : null}
      </div>
    </Surface>
  );
}
