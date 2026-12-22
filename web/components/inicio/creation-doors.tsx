'use client';

import Link from 'next/link';
import { useState, useSyncExternalStore, type DragEvent, type ReactElement, type ReactNode } from 'react';
import { Upload } from 'lucide-react';
import { LONG_VIDEOS_HREF, SHORTS_HREF, STREAMS_HREF, type ProduceFormat } from '@/lib/clips/routes';
import { cn } from '@/lib/utils';
import { DS_FOCUS_RING } from '@/components/ds/button';
import { useStudioActivity } from '@/components/providers/studio-activity-provider';
import { doorToPlay } from './door-playback';
import type { DragPayloadKind, PortalTarget } from './entry-classifier';

type DoorConfig<Id extends PortalTarget> = {
  readonly id: Id;
  readonly href: string;
  readonly title: string;
  readonly caption: string;
  readonly dropHint: string;
  readonly accepts: DragPayloadKind;
};

const MATCH_DOORS: readonly DoorConfig<ProduceFormat>[] = [
  {
    id: 'full',
    href: LONG_VIDEOS_HREF,
    title: 'Demo completa',
    caption: 'La partida entera',
    dropHint: 'Soltar demo en Demo completa',
    accepts: 'demo',
  },
  {
    id: 'short',
    href: SHORTS_HREF,
    title: 'Short',
    caption: 'Las mejores jugadas',
    dropHint: 'Soltar demo en Short',
    accepts: 'demo',
  },
];

const ALL_DOORS: readonly DoorConfig<PortalTarget>[] = [
  ...MATCH_DOORS,
  {
    id: 'stream',
    href: STREAMS_HREF,
    title: 'Clips de stream',
    caption: 'Tu directo, en trozos',
    dropHint: 'Soltar MP4 en Clips de stream',
    accepts: 'video',
  },
];

const SAMPLE_PATH: Record<PortalTarget, string> = {
  full: '/inicio/demo-completa',
  short: '/inicio/short',
  stream: '/inicio/clips-de-stream',
};

const STILL_QUERY = '(prefers-reduced-motion: reduce), (forced-colors: active)';

function subscribeToStillQuery(listener: () => void): () => void {
  const media = window.matchMedia(STILL_QUERY);
  media.addEventListener('change', listener);
  return () => media.removeEventListener('change', listener);
}

function usePrefersStill(): boolean {
  return useSyncExternalStore(
    subscribeToStillQuery,
    () => window.matchMedia(STILL_QUERY).matches,
    () => true,
  );
}

function useDoorAttention() {
  const { captureActive, windowActive } = useStudioActivity();
  const reducedMotion = usePrefersStill();
  const [hovered, setHovered] = useState<PortalTarget | null>(null);
  const [focused, setFocused] = useState<PortalTarget | null>(null);

  return {
    playing: doorToPlay({ hovered, focused }, { reducedMotion, captureActive, windowActive }),
    handlersFor: (id: PortalTarget) => ({
      onPointerEnter: () => setHovered(id),
      onPointerLeave: () => setHovered(null),
      onFocus: () => setFocused(id),
      onBlur: () => setFocused(null),
    }),
  };
}

function DoorSample({ id, playing }: { readonly id: PortalTarget; readonly playing: boolean }): ReactElement {
  const path = SAMPLE_PATH[id];
  return (
    <>
      <img src={`${path}.webp`} alt="" draggable={false} decoding="async" className="absolute inset-0 size-full object-cover" />
      {playing ? (
        <video
          src={`${path}.webm`}
          poster={`${path}.webp`}
          autoPlay
          muted
          loop
          playsInline
          disablePictureInPicture
          tabIndex={-1}
          className="absolute inset-0 size-full object-cover"
        />
      ) : null}
    </>
  );
}

function DoorArtwork({ id, playing }: { readonly id: PortalTarget; readonly playing: boolean }): ReactElement {
  const sample = <DoorSample id={id} playing={playing} />;
  if (id === 'full') return <span className="sp-door-screen">{sample}</span>;
  if (id === 'short') return <span className="sp-door-phone">{sample}</span>;
  return (
    <span className="sp-door-stream">
      <span className="sp-door-tape">
        <img src="/inicio/cinta.webp" alt="" draggable={false} decoding="async" className="size-full object-cover" />
        <span className="sp-door-mark" />
        <span className="sp-door-mark" />
        <span className="sp-door-mark" />
      </span>
      <span className="sp-door-cuts">
        <span className="sp-door-cuts-sheet">
          {sample}
          <span className="sp-door-cut-frames">
            <span />
            <span />
            <span />
          </span>
        </span>
      </span>
    </span>
  );
}

function DoorFace({
  door,
  playing,
  dropping,
}: {
  readonly door: DoorConfig<PortalTarget>;
  readonly playing: boolean;
  readonly dropping: boolean;
}): ReactElement {
  return (
    <>
      <span aria-hidden className="sp-door-stage">
        <DoorArtwork id={door.id} playing={playing} />
      </span>
      <span className="flex flex-col gap-0.5 px-4 py-3">
        <span className="text-[16px] font-semibold text-(--sp-ink-1)">{door.title}</span>{' '}
        {dropping ? (
          <span className="inline-flex items-center gap-1.5 text-[13px] font-medium text-(--sp-brand-pulse)">
            <Upload aria-hidden className="size-3.5 shrink-0" />
            {door.dropHint}
          </span>
        ) : (
          <span className="text-[13px] text-(--sp-ink-2)">{door.caption}</span>
        )}
      </span>
    </>
  );
}

const DOOR_CLASS = cn('sp-door flex w-full flex-col overflow-hidden text-left', DS_FOCUS_RING);

function DropDoor({
  door,
  dragPayloadKind,
  busy,
  onDropFiles,
  children,
}: {
  readonly door: DoorConfig<PortalTarget>;
  readonly dragPayloadKind: DragPayloadKind | null;
  readonly busy: boolean;
  readonly onDropFiles: (target: PortalTarget, files: File[]) => void;
  readonly children: (dropping: boolean) => ReactNode;
}): ReactElement {
  const [over, setOver] = useState(false);
  const accepting = dragPayloadKind === door.accepts;

  let state = 'idle';
  if (over && dragPayloadKind !== null) state = 'hovered';
  else if (accepting) state = 'accepting';
  else if (dragPayloadKind !== null) state = 'receded';

  const onDragEnter = (event: DragEvent<HTMLDivElement>): void => {
    event.preventDefault();
    if (!busy) setOver(true);
  };

  const onDragLeave = (event: DragEvent<HTMLDivElement>): void => {
    if (event.relatedTarget instanceof Node && event.currentTarget.contains(event.relatedTarget)) return;
    setOver(false);
  };

  const onDrop = (event: DragEvent<HTMLDivElement>): void => {
    event.preventDefault();
    event.stopPropagation();
    setOver(false);
    if (busy) return;
    const files = Array.from(event.dataTransfer.files);
    if (files.length > 0) onDropFiles(door.id, files);
  };

  return (
    <div
      data-door={door.id}
      data-drop-state={state}
      onDragEnter={onDragEnter}
      onDragOver={(event) => event.preventDefault()}
      onDragLeave={onDragLeave}
      onDrop={onDrop}
      className="sp-door-slot"
    >
      {children(accepting || state === 'hovered')}
    </div>
  );
}

type DoorDropProps = {
  readonly dragPayloadKind: DragPayloadKind | null;
  readonly busy: boolean;
  readonly onDropFiles: (target: PortalTarget, files: File[]) => void;
};

export function CreationDoors({
  dragPayloadKind,
  busy,
  onDropFiles,
}: DoorDropProps): ReactElement {
  const { playing, handlersFor } = useDoorAttention();
  return (
    <section aria-label="Formatos de creación" className="grid grid-cols-1 gap-4 sm:grid-cols-3">
      {ALL_DOORS.map((door) => (
        <DropDoor key={door.id} door={door} dragPayloadKind={dragPayloadKind} busy={busy} onDropFiles={onDropFiles}>
          {(dropping) => (
            <Link href={door.href} className={DOOR_CLASS} {...handlersFor(door.id)}>
              <DoorFace door={door} playing={playing === door.id} dropping={dropping} />
            </Link>
          )}
        </DropDoor>
      ))}
    </section>
  );
}

export function MatchDoors({
  selected,
  onSelect,
  dragPayloadKind,
  busy,
  onDropFiles,
}: DoorDropProps & {
  readonly selected: ProduceFormat | null;
  readonly onSelect: (format: ProduceFormat) => void;
}): ReactElement {
  const { playing, handlersFor } = useDoorAttention();
  return (
    <section aria-label="Formatos de creación" className="grid grid-cols-1 gap-4 sm:grid-cols-2">
      {MATCH_DOORS.map((door) => (
        <DropDoor key={door.id} door={door} dragPayloadKind={dragPayloadKind} busy={busy} onDropFiles={onDropFiles}>
          {(dropping) => (
            <button
              type="button"
              aria-pressed={selected === door.id}
              onClick={() => onSelect(door.id)}
              className={DOOR_CLASS}
              {...handlersFor(door.id)}
            >
              <DoorFace door={door} playing={playing === door.id} dropping={dropping} />
            </button>
          )}
        </DropDoor>
      ))}
    </section>
  );
}
