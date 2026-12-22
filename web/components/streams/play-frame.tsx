'use client';

import { useEffect, useRef, useState, type ReactNode } from 'react';
import { streamsApi } from '@/lib/api/streams';
import { createSlotPool } from '@/lib/streams/slot-pool';
import { useSeen } from '@/components/streams/use-seen';
import { cn } from '@/lib/utils';

const FRAME_SLOTS = createSlotPool(3);

function drawCover(canvas: HTMLCanvasElement, video: HTMLVideoElement): boolean {
  const context = canvas.getContext('2d');
  const { videoWidth, videoHeight } = video;
  if (!context || videoWidth <= 0 || videoHeight <= 0) return false;
  const scale = Math.max(canvas.width / videoWidth, canvas.height / videoHeight);
  const width = canvas.width / scale;
  const height = canvas.height / scale;
  context.drawImage(video, (videoWidth - width) / 2, (videoHeight - height) / 2, width, height, 0, 0, canvas.width, canvas.height);
  return true;
}

export function PlayFrame({
  jobId,
  seconds,
  width,
  height,
  className,
  children,
}: {
  jobId: string;
  seconds: number;
  width: number;
  height: number;
  className?: string;
  children?: ReactNode;
}): ReactNode {
  const { ref, seen } = useSeen<HTMLSpanElement>();
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [phase, setPhase] = useState<'waiting' | 'ready' | 'failed'>('waiting');
  const [granted, setGranted] = useState(false);
  const capturing = seen && phase === 'waiting';
  useEffect(() => {
    if (!capturing) return;
    return FRAME_SLOTS.request(() => setGranted(true));
  }, [capturing]);
  const finish = (video: HTMLVideoElement, next: 'ready' | 'failed') => {
    video.removeAttribute('src');
    video.load();
    setPhase(next);
  };
  return (
    <span ref={ref} className={cn('relative block overflow-hidden bg-(--sp-surface-elevated)', className)}>
      <canvas ref={canvasRef} width={width} height={height} aria-hidden className={cn('size-full', phase !== 'ready' && 'invisible')} />
      {capturing && granted ? (
        <video
          src={streamsApi.sourceUrl(jobId)}
          preload="metadata"
          muted
          playsInline
          aria-hidden
          className="absolute inset-0 size-full opacity-0"
          onLoadedMetadata={(event) => {
            event.currentTarget.currentTime = seconds;
          }}
          onSeeked={(event) => {
            const canvas = canvasRef.current;
            finish(event.currentTarget, canvas && drawCover(canvas, event.currentTarget) ? 'ready' : 'failed');
          }}
          onError={(event) => finish(event.currentTarget, 'failed')}
        />
      ) : null}
      {children}
    </span>
  );
}
