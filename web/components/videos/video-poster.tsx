'use client';

import { useEffect, useRef, useState, type ReactNode } from 'react';
import { CoverImage } from '@/components/ds/cover-image';

const FRAME_SECONDS = 3;

export type VideoPosterProps = {
  posterUrl: string | undefined;
  videoUrl?: string | undefined;
  alt?: string;
  fallback: ReactNode;
  loading?: 'lazy' | 'eager';
};

export function VideoPoster({ posterUrl, alt = '', videoUrl, fallback, loading = 'lazy' }: VideoPosterProps): ReactNode {
  return (
    <CoverImage
      src={posterUrl}
      alt={alt}
      loading={loading}
      fallback={videoUrl ? <VideoFrame key={videoUrl} videoUrl={videoUrl} fallback={fallback} loading={loading} /> : fallback}
    />
  );
}

function VideoFrame({ videoUrl, fallback, loading }: { videoUrl: string; fallback: ReactNode; loading: 'lazy' | 'eager' }): ReactNode {
  const holder = useRef<HTMLSpanElement>(null);
  const [visible, setVisible] = useState(loading === 'eager');
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const node = holder.current;
    if (loading === 'eager' || node === null || failed) return;
    const observer = new IntersectionObserver((entries) => {
      setVisible(entries.some((entry) => entry.isIntersecting));
    }, { rootMargin: '200px' });
    observer.observe(node);
    return () => observer.disconnect();
  }, [loading, failed]);

  if (failed) return fallback;
  return (
    <span ref={holder} className="relative block size-full">
      <span className="absolute inset-0">{fallback}</span>
      {visible ? (
        <video
          src={`${videoUrl}#t=${FRAME_SECONDS}`}
          preload="metadata"
          muted
          playsInline
          disablePictureInPicture
          tabIndex={-1}
          aria-hidden
          className="pointer-events-none absolute inset-0 size-full object-cover"
          onError={() => setFailed(true)}
        />
      ) : null}
    </span>
  );
}
