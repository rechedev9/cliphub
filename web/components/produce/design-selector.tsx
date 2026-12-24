'use client';

import { useId, useRef, useState, type FocusEvent, type KeyboardEvent, type ReactNode } from 'react';
import { Check } from 'lucide-react';
import type { DesignGalleryItem } from '@/lib/design-gallery';
import { cn } from '@/lib/utils';
import { DS_FOCUS_RING } from '@/components/ds/button';

export function SafeCoverImage({
  src,
  className,
  loading = 'lazy',
}: {
  src: string | undefined;
  className?: string;
  loading?: 'lazy' | 'eager';
}): ReactNode {
  const [failedSrc, setFailedSrc] = useState<string | null>(null);

  const check = (node: HTMLImageElement | null): void => {
    if (node !== null && node.complete && node.naturalWidth === 0) setFailedSrc(src ?? null);
  };

  if (src === undefined || failedSrc === src) return null;

  return (
    <img
      key={src}
      ref={check}
      src={src}
      alt=""
      loading={loading}
      decoding="async"
      onError={() => setFailedSrc(src)}
      className={cn('size-full object-cover', className)}
    />
  );
}

export type DesignSelectorShape = 'video' | 'band' | 'scoreboard';

const SHAPE: Readonly<Record<DesignSelectorShape, { grid: string; thumb: string }>> = {
  video: { grid: 'grid-cols-[repeat(auto-fill,minmax(8rem,1fr))]', thumb: 'aspect-video' },
  scoreboard: { grid: 'grid-cols-[repeat(auto-fill,minmax(10rem,1fr))]', thumb: 'aspect-[16/5]' },
  band: { grid: 'grid-cols-[repeat(auto-fill,minmax(10rem,1fr))]', thumb: 'aspect-[628/186]' },
};

export function DesignSelector({
  label,
  items,
  shape,
  disabled = false,
  describedBy,
  backdrop,
  artwork,
  onSelect,
}: {
  label: string;
  items: readonly DesignGalleryItem[];
  shape: DesignSelectorShape;
  disabled?: boolean;
  describedBy?: string;
  backdrop?: ReactNode;
  artwork?: (item: DesignGalleryItem) => ReactNode;
  onSelect: (id: string) => void;
}): ReactNode {
  const labelId = useId();
  const buttons = useRef<(HTMLButtonElement | null)[]>([]);
  const [active, setActive] = useState<string | null>(null);
  const tabStop = items.some((item) => item.id === active)
    ? active
    : (items.find((item) => item.selected) ?? items[0])?.id;

  function move(event: KeyboardEvent<HTMLDivElement>): void {
    const index = buttons.current.findIndex((node) => node !== null && node === event.target);
    if (index < 0 || index >= items.length) return;
    const last = items.length - 1;
    let next: number | null = null;
    if (event.key === 'Home') next = 0;
    if (event.key === 'End') next = last;
    if (event.key === 'ArrowRight' || event.key === 'ArrowDown') next = index === last ? 0 : index + 1;
    if (event.key === 'ArrowLeft' || event.key === 'ArrowUp') next = index === 0 ? last : index - 1;
    if (next === null) return;
    event.preventDefault();
    buttons.current[next]?.focus();
  }

  function leave(event: FocusEvent<HTMLDivElement>): void {
    const to = event.relatedTarget;
    if (!(to instanceof Node && event.currentTarget.contains(to))) setActive(null);
  }

  return (
    <div className="grid min-w-0 gap-1.5">
      <p id={labelId} className="text-xs text-(--sp-ink-2)">
        {label}
      </p>
      <div
        role="radiogroup"
        aria-labelledby={labelId}
        aria-describedby={describedBy}
        aria-disabled={disabled || undefined}
        onKeyDown={move}
        onBlur={leave}
        className={cn('grid min-w-0 gap-2', SHAPE[shape].grid)}
      >
        {items.map((item, index) => (
          <button
            key={item.id}
            ref={(node) => {
              buttons.current[index] = node;
            }}
            type="button"
            role="radio"
            aria-checked={item.selected}
            tabIndex={item.id === tabStop ? 0 : -1}
            disabled={disabled}
            onFocus={() => setActive(item.id)}
            onClick={() => {
              if (!item.selected) onSelect(item.id);
            }}
            className={cn(
              'flex min-w-0 cursor-pointer flex-col gap-1.5 rounded-[var(--sp-radius-control)] border p-1.5 text-left transition-colors',
              'disabled:cursor-not-allowed disabled:opacity-50',
              item.selected
                ? 'border-(--sp-brand-pulse)/70 bg-(--sp-surface-elevated)'
                : 'border-(--sp-hairline) bg-(--sp-surface-card) hover:border-(--sp-hairline-strong)',
              DS_FOCUS_RING,
            )}
          >
            <span
              className={cn(
                'relative isolate block w-full overflow-hidden rounded-[calc(var(--sp-radius-control)-2px)] bg-(--sp-canvas)',
                SHAPE[shape].thumb,
              )}
            >
              {backdrop}
              {artwork ? artwork(item) : <SafeCoverImage src={item.image} className="absolute inset-0 object-contain" />}
              {item.selected ? (
                <span className="absolute top-1 right-1 grid size-5 place-items-center rounded-full bg-(--sp-brand-pulse) text-(--sp-ink-1)">
                  <Check aria-hidden className="size-3.5" />
                </span>
              ) : null}
            </span>
            <span className="flex min-w-0 flex-col px-0.5">
              <span className="truncate text-xs font-semibold text-(--sp-ink-1)">{item.label}</span>
              {item.note ? <span className="truncate text-xs text-(--sp-ink-3)">{item.note}</span> : null}
            </span>
          </button>
        ))}
      </div>
    </div>
  );
}
