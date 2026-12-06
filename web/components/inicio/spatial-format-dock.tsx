'use client';

import Link from 'next/link';
import { useState, type CSSProperties, type DragEvent, type MouseEvent, type ReactElement } from 'react';
import { ArrowRight, Upload } from 'lucide-react';
import { LONG_VIDEOS_HREF, SHORTS_HREF, STREAMS_HREF } from '@/lib/clips/routes';
import { cn } from '@/lib/utils';
import { Badge } from '@/components/ds/badge';
import { DS_FOCUS_RING } from '@/components/ds/button';
import { Surface } from '@/components/ds/surface';
import type { DragPayloadKind, PortalTarget } from './entry-classifier';

type DockCardConfig = {
  readonly id: PortalTarget;
  readonly href: string;
  readonly title: string;
  readonly aspectTag: string;
  readonly description: string;
  readonly cta: string;
  readonly dropHint: string;
  readonly accepts: DragPayloadKind;
};

const DOCK_CARDS: readonly DockCardConfig[] = [
  {
    id: 'full',
    href: LONG_VIDEOS_HREF,
    title: 'Demo completa',
    aspectTag: '16:9',
    description: 'La partida entera o un resumen de jugadas en panorámico con HUD y segunda cámara.',
    cta: 'Preparar demo completa',
    dropHint: 'Soltar demo en Demo completa',
    accepts: 'demo',
  },
  {
    id: 'short',
    href: SHORTS_HREF,
    title: 'Short',
    aspectTag: '9:16',
    description: 'Elige una demo y un jugador para montar Shorts o un Lote vertical en minutos.',
    cta: 'Crear Short',
    dropHint: 'Soltar demo en Short',
    accepts: 'demo',
  },
  {
    id: 'stream',
    href: STREAMS_HREF,
    title: 'Clips de stream',
    aspectTag: 'Stream · MP4',
    description: 'Pega un directo o sube un MP4 para detectar jugadas y picos de voz en Shorts.',
    cta: 'Recortar un stream',
    dropHint: 'Soltar MP4 en Clips de stream',
    accepts: 'video',
  },
];

function MonitorObject({ active }: { readonly active: boolean }): ReactElement {
  return (
    <div className="flex flex-col items-center">
      <div className="sp-dock-monitor">
        <div className="sp-dock-monitor-screen">
          <div className="sp-dock-layer-back absolute inset-0 bg-gradient-to-tr from-black/50 via-transparent to-white/5" />
          <div className="sp-dock-layer-mid absolute top-2 left-2 flex items-center gap-1.5">
            <span className="size-1.5 rounded-full bg-(--sp-brand-pulse)" />
            <span className="h-1.5 w-8 rounded-full bg-white/25" />
          </div>
          <div className="sp-dock-layer-mid absolute top-2 right-2 h-4 w-6 rounded-[3px] border border-white/15 bg-white/5" />
          <div className="sp-dock-layer-front absolute right-2.5 bottom-2.5 left-2.5 flex items-center justify-between gap-2 rounded-[4px] border border-white/12 bg-black/55 px-2 py-1">
            <span className="h-1 w-10 rounded-full bg-white/45" />
            <span
              className={cn(
                'h-1.5 w-6 rounded-full transition-colors',
                active ? 'bg-(--sp-brand-pulse)' : 'bg-white/25',
              )}
            />
          </div>
        </div>
      </div>
      <div className="sp-dock-monitor-stand" />
    </div>
  );
}

function PhoneObject({ active }: { readonly active: boolean }): ReactElement {
  return (
    <div className="sp-dock-phone">
      <div className="sp-dock-phone-screen">
        <div className="sp-dock-layer-back mx-auto mt-1.5 h-1 w-5 rounded-full bg-white/20" />
        <div className="sp-dock-layer-mid mx-2 mt-2 h-11 rounded-[5px] border border-white/12 bg-white/6" />
        <div className="sp-dock-layer-front mx-2 mt-2 flex flex-col gap-1">
          <span
            className={cn(
              'mx-auto h-1.5 w-9 rounded-full transition-colors',
              active ? 'bg-(--sp-brand-pulse)' : 'bg-white/65',
            )}
          />
          <span className="mx-auto h-1 w-6 rounded-full bg-white/30" />
        </div>
        <div className="sp-dock-layer-mid absolute right-2 bottom-2 left-2 flex items-center justify-between">
          <span className="h-1 w-5 rounded-full bg-white/25" />
          <span className="size-2 rounded-full border border-white/30" />
        </div>
      </div>
    </div>
  );
}

function BroadcastConsoleObject({ active }: { readonly active: boolean }): ReactElement {
  const bars = [32, 62, 44, 88, 54, 96, 40, 74, 50, 82, 36];
  return (
    <div className="sp-dock-console">
      <div className="sp-dock-layer-mid flex items-center justify-between">
        <div className="flex items-center gap-1.5">
          <span className={cn('size-2 rounded-full', active ? 'bg-(--sp-brand-pulse)' : 'bg-(--sp-success)')} />
          <span className="h-1.5 w-10 rounded-full bg-white/30" />
        </div>
        <span className="h-1.5 w-6 rounded-full bg-white/15" />
      </div>
      <div className="sp-dock-layer-front flex h-12 items-end justify-between gap-1 rounded-[5px] border border-white/10 bg-black/50 px-2.5 py-2">
        {bars.map((height, index) => (
          <span
            key={index}
            style={{ height: `${height}%` }}
            className={cn(
              'w-1.5 rounded-full transition-colors',
              index === 3 || index === 5 ? 'bg-(--sp-brand-pulse)' : 'bg-white/30',
            )}
          />
        ))}
      </div>
      <div className="sp-dock-layer-back flex items-center justify-between gap-2">
        <span className="h-1.5 flex-1 rounded-full bg-white/15" />
        <span className="h-2.5 w-8 rounded-[3px] border border-white/15 bg-white/8" />
      </div>
    </div>
  );
}

function DockArtwork({ id, active }: { readonly id: PortalTarget; readonly active: boolean }): ReactElement {
  if (id === 'full') return <MonitorObject active={active} />;
  if (id === 'short') return <PhoneObject active={active} />;
  return <BroadcastConsoleObject active={active} />;
}

function SpatialPortalCard({
  card,
  dragPayloadKind,
  busy,
  onDropFiles,
}: {
  readonly card: DockCardConfig;
  readonly dragPayloadKind: DragPayloadKind | null;
  readonly busy: boolean;
  readonly onDropFiles: (target: PortalTarget, files: File[]) => void;
}): ReactElement {
  const [tilt, setTilt] = useState<{ readonly x: number; readonly y: number; readonly z: number }>({
    x: 0,
    y: 0,
    z: 0,
  });
  const [hoveredDrag, setHoveredDrag] = useState(false);

  const isMagnetic = dragPayloadKind !== null && dragPayloadKind === card.accepts;
  const isReceded = dragPayloadKind !== null && dragPayloadKind !== card.accepts;

  let portalState: 'idle' | 'magnetic' | 'hovered' | 'receded' = 'idle';
  if (hoveredDrag && dragPayloadKind !== null) {
    portalState = 'hovered';
  } else if (isMagnetic) {
    portalState = 'magnetic';
  } else if (isReceded) {
    portalState = 'receded';
  }

  const onMouseMove = (event: MouseEvent<HTMLDivElement>): void => {
    const rect = event.currentTarget.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    const nx = (event.clientX - rect.left) / rect.width - 0.5;
    const ny = (event.clientY - rect.top) / rect.height - 0.5;
    setTilt({
      x: Number((-ny * 8).toFixed(2)),
      y: Number((nx * 10).toFixed(2)),
      z: 10,
    });
  };

  const resetTilt = (): void => {
    setTilt({ x: 0, y: 0, z: 0 });
  };

  const onDragEnter = (event: DragEvent<HTMLDivElement>): void => {
    event.preventDefault();
    if (!busy) setHoveredDrag(true);
  };

  const onDragOver = (event: DragEvent<HTMLDivElement>): void => {
    event.preventDefault();
  };

  const onDragLeave = (event: DragEvent<HTMLDivElement>): void => {
    if (event.relatedTarget instanceof Node && event.currentTarget.contains(event.relatedTarget)) {
      return;
    }
    setHoveredDrag(false);
  };

  const onDrop = (event: DragEvent<HTMLDivElement>): void => {
    event.preventDefault();
    event.stopPropagation();
    setHoveredDrag(false);
    if (busy) return;
    const files = Array.from(event.dataTransfer.files);
    if (files.length > 0) {
      onDropFiles(card.id, files);
    }
  };

  const artworkStyle: CSSProperties & {
    '--sp-tilt-x': string;
    '--sp-tilt-y': string;
    '--sp-lift-z': string;
  } = {
    '--sp-tilt-x': `${hoveredDrag ? 4 : tilt.x}deg`,
    '--sp-tilt-y': `${hoveredDrag ? 0 : tilt.y}deg`,
    '--sp-lift-z': `${hoveredDrag || isMagnetic ? 14 : tilt.z}px`,
  };

  const glowStyle: CSSProperties & { '--sp-glow-color'?: string } = {
    '--sp-glow-color':
      hoveredDrag || isMagnetic ? 'rgba(255, 90, 31, 0.24)' : 'rgba(255, 255, 255, 0.08)',
  };

  const highlighted = hoveredDrag || isMagnetic || tilt.z > 0;

  return (
    <div
      style={glowStyle}
      onMouseMove={onMouseMove}
      onMouseLeave={resetTilt}
      onDragEnter={onDragEnter}
      onDragOver={onDragOver}
      onDragLeave={onDragLeave}
      onDrop={onDrop}
      className="sp-stage-glow sp-dock-glow group relative"
    >
      <Surface
        level="z2"
        rim
        interactive
        data-portal-target={card.id}
        data-portal-state={portalState}
        className="sp-dock-card relative z-10 flex h-full flex-col overflow-hidden"
      >
        <Link
          href={card.href}
          aria-label={`${card.title}: ${card.cta}`}
          className={cn('absolute inset-0 z-20 rounded-[inherit]', DS_FOCUS_RING)}
        >
          <span className="sr-only">{card.cta}</span>
        </Link>

        <div aria-hidden className="sp-dock-stage sp-spatial-stage pointer-events-none">
          <div style={artworkStyle} className="sp-dock-object">
            <DockArtwork id={card.id} active={highlighted} />
          </div>
        </div>

        <div className="pointer-events-none relative z-10 flex flex-1 flex-col gap-2.5 p-4">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-[16px] font-semibold text-(--sp-ink-1)">{card.title}</h2>
            <Badge tone={isMagnetic || hoveredDrag ? 'brand' : 'neutral'} mono>
              {card.aspectTag}
            </Badge>
          </div>

          <p className="flex-1 text-[13px] leading-relaxed text-(--sp-ink-2)">{card.description}</p>

          <div className="flex items-center justify-between gap-2 border-t border-(--sp-hairline) pt-2.5 text-[13px] font-medium">
            {isMagnetic || hoveredDrag ? (
              <span className="inline-flex items-center gap-1.5 text-(--sp-brand-pulse)">
                <Upload aria-hidden className="size-3.5" />
                {card.dropHint}
              </span>
            ) : (
              <span className="inline-flex items-center gap-1.5 text-(--sp-ink-1)">
                {card.cta}
                <ArrowRight
                  aria-hidden
                  className="size-3.5 transition-transform duration-150 group-hover:translate-x-0.5"
                />
              </span>
            )}
          </div>
        </div>
      </Surface>
    </div>
  );
}

export function SpatialFormatDock({
  dragPayloadKind,
  busy,
  onDropFiles,
}: {
  readonly dragPayloadKind: DragPayloadKind | null;
  readonly busy: boolean;
  readonly onDropFiles: (target: PortalTarget, files: File[]) => void;
}): ReactElement {
  return (
    <section aria-label="Formatos de creación" className="grid grid-cols-1 gap-4 overflow-x-clip md:grid-cols-3">
      {DOCK_CARDS.map((card) => (
        <SpatialPortalCard
          key={card.id}
          card={card}
          dragPayloadKind={dragPayloadKind}
          busy={busy}
          onDropFiles={onDropFiles}
        />
      ))}
    </section>
  );
}
