'use client';

import type { ReactNode } from 'react';

export type VideoPosterProps = {
  posterUrl: string | undefined;
  videoUrl?: string | undefined;
  fallback: ReactNode;
  loading?: 'lazy' | 'eager';
};

export function VideoPoster({ posterUrl, fallback, loading = 'lazy' }: VideoPosterProps): ReactNode {
  if (posterUrl !== undefined) {
    return (
      <img
        src={posterUrl}
        alt=""
        loading={loading}
        decoding="async"
        className="size-full object-cover"
      />
    );
  }
  return <>{fallback}</>;
}
