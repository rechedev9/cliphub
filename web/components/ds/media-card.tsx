import Link from 'next/link';
import type { ReactElement, ReactNode } from 'react';
import { cn } from '@/lib/utils';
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
  const mediaBox = (
    <div
      className={cn(
        'group/media relative w-full overflow-hidden rounded-t-[calc(var(--sp-radius-card)-1px)] bg-(--sp-canvas)',
        capHeight ? CAPPED_ASPECT_CLASS[aspect] : ASPECT_CLASS[aspect],
      )}
    >
      {posterUrl ? (
        <img
          src={posterUrl}
          alt={posterAlt ?? title}
          loading="lazy"
          decoding="async"
          className="size-full object-cover"
        />
      ) : (
        <div className="grid size-full place-items-center">{fallback}</div>
      )}

      <span
        aria-hidden
        className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black/75 via-transparent to-black/20"
      />

      {status ? <div className="absolute top-2.5 left-2.5 z-10 flex items-center gap-1.5">{status}</div> : null}
      {badge ? <div className="absolute top-2.5 right-2.5 z-10 flex items-center gap-1.5">{badge}</div> : null}
      {duration ? (
        <span className="absolute right-2.5 bottom-2.5 z-10 rounded-[var(--sp-radius-control)] border border-(--sp-hairline-strong) bg-black/80 px-1.5 py-0.5 font-mono text-xs text-(--sp-ink-1) tabular-nums">
          {duration}
        </span>
      ) : null}

      {actions ? (
        <div
          className={cn(
            'pointer-events-none absolute inset-0 z-20 flex items-center justify-center gap-2 bg-black/70 opacity-0',
            'transition-opacity duration-150 ease-out',
            'group-hover/media:pointer-events-auto group-hover/media:opacity-100',
            'group-focus-within/media:pointer-events-auto group-focus-within/media:opacity-100',
            '[@media(hover:none)]:pointer-events-auto [@media(hover:none)]:opacity-100',
          )}
        >
          {actions}
        </div>
      ) : null}
    </div>
  );

  const body = (
    <div className="flex min-w-0 flex-1 flex-col gap-1 px-3.5 py-3">
      <div className="flex min-w-0 items-start justify-between gap-2">
        <h3 className="truncate text-[13px] font-semibold text-(--sp-ink-1)">{title}</h3>
      </div>
      {subtitle ? <div className="truncate text-xs text-(--sp-ink-2)">{subtitle}</div> : null}
      {footer ? <div className="mt-1.5 flex items-center justify-between gap-2 pt-1.5 border-t border-(--sp-hairline)">{footer}</div> : null}
    </div>
  );

  let cardContent = (
    <>
      {mediaBox}
      {body}
    </>
  );
  if (href) {
    cardContent = (
      <Link href={href} className="block focus-visible:outline-none">
        {mediaBox}
        {body}
      </Link>
    );
  } else if (onClick) {
    cardContent = (
      <button type="button" onClick={onClick} className="flex flex-1 flex-col text-left focus-visible:outline-none">
        {mediaBox}
        {body}
      </button>
    );
  }

  return (
    <Surface
      level="z2"
      interactive={href !== undefined || onClick !== undefined}
      data-slot="ds-media-card"
      data-selected={selected ? 'true' : undefined}
      className={cn(
        'flex flex-col overflow-hidden',
        selected && 'border-white/40 ring-1 ring-white/25',
        className,
      )}
    >
      {cardContent}
    </Surface>
  );
}
