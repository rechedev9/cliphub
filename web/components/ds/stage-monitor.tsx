'use client';

import { useState, type CSSProperties, type MouseEvent, type ReactElement, type ReactNode } from 'react';
import { cn } from '@/lib/utils';
import { Surface } from './surface';

export type StageMonitorAspect = '16:9' | '9:16' | 'auto';

const ASPECT_CLASS: Record<StageMonitorAspect, string> = {
  '16:9': 'aspect-video',
  '9:16': 'aspect-[9/16] max-h-[68vh] mx-auto',
  auto: '',
};

export type StageMonitorProps = {
  title?: ReactNode;
  subtitle?: ReactNode;
  headerActions?: ReactNode;
  footer?: ReactNode;
  aspect?: StageMonitorAspect;
  glowColor?: string;
  interactiveTilt?: boolean;
  children: ReactNode;
  className?: string;
};

export function StageMonitor({
  title,
  subtitle,
  headerActions,
  footer,
  aspect = '16:9',
  glowColor,
  interactiveTilt = false,
  children,
  className,
}: StageMonitorProps): ReactElement {
  const [tilt, setTilt] = useState<{ x: number; y: number }>({ x: 0, y: 0 });

  const onMouseMove = (event: MouseEvent<HTMLDivElement>): void => {
    if (!interactiveTilt) return;
    const rect = event.currentTarget.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    const nx = (event.clientX - rect.left) / rect.width - 0.5;
    const ny = (event.clientY - rect.top) / rect.height - 0.5;
    setTilt({ x: Number((-ny * 3).toFixed(2)), y: Number((nx * 3).toFixed(2)) });
  };

  const onMouseLeave = (): void => {
    if (interactiveTilt) setTilt({ x: 0, y: 0 });
  };

  const glowStyle: CSSProperties & { '--sp-glow-color'?: string } = glowColor
    ? { '--sp-glow-color': glowColor }
    : {};

  const layerStyle: CSSProperties & {
    '--sp-tilt-x'?: string;
    '--sp-tilt-y'?: string;
  } = interactiveTilt
    ? { '--sp-tilt-x': `${tilt.x}deg`, '--sp-tilt-y': `${tilt.y}deg` }
    : {};

  return (
    <div
      data-slot="ds-stage-monitor"
      style={glowStyle}
      onMouseMove={onMouseMove}
      onMouseLeave={onMouseLeave}
      className={cn('sp-stage-glow relative flex flex-col gap-3', className)}
    >
      {title || subtitle || headerActions ? (
        <div className="relative z-10 flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0">
            {title ? <div className="truncate text-[14px] font-semibold text-(--sp-ink-1)">{title}</div> : null}
            {subtitle ? <div className="truncate text-xs text-(--sp-ink-2)">{subtitle}</div> : null}
          </div>
          {headerActions ? <div className="flex shrink-0 items-center gap-2">{headerActions}</div> : null}
        </div>
      ) : null}

      <div className="sp-spatial-stage relative z-10">
        <div style={layerStyle} className={cn(interactiveTilt && 'sp-spatial-layer')}>
          <Surface
            level="z3"
            radius="card"
            className={cn('relative overflow-hidden bg-(--sp-canvas)', ASPECT_CLASS[aspect])}
          >
            {children}
          </Surface>
        </div>
      </div>

      {footer ? <div className="relative z-10 flex flex-wrap items-center justify-between gap-2">{footer}</div> : null}
    </div>
  );
}
