'use client';

import { useState, type ReactNode } from 'react';
import { cn } from '@/lib/utils';

export type CoverImageProps = {
  fallback?: ReactNode;
  alt?: string;
  src: string | undefined;
  className?: string;
  loading?: 'lazy' | 'eager';
};

export function CoverImage({ src, alt = '', fallback = null, className, loading = 'lazy' }: CoverImageProps): ReactNode {
  const [failedSrc, setFailedSrc] = useState<string | null>(null);

  const check = (node: HTMLImageElement | null): void => {
    if (node !== null && node.complete && node.naturalWidth === 0) setFailedSrc(src ?? null);
  };

  if (!src || failedSrc === src) return fallback;

  return (
    <img
      key={src}
      ref={check}
      src={src}
      alt={alt}
      draggable={false}
      loading={loading}
      decoding="async"
      onError={() => setFailedSrc(src)}
      className={cn('size-full object-cover', className)}
    />
  );
}
