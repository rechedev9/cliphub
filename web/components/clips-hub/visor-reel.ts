import type { VisorEntry } from '../../lib/clips/visor-queue.ts';
import { resolveMapPlate, resolveMapPlateId } from '../../lib/map-plate.ts';

export type VisorReelOffset = -1 | 0 | 1;

export type VisorReelSlot = {
  entry: VisorEntry;
  index: number;
  offset: VisorReelOffset;
  mountVideo: boolean;
  posterOnly: boolean;
  depthTier: 'z1' | 'z3';
  spatialTransform: string;
};

export type VisorCutHandoffMetadata = {
  readyForCut: boolean;
  format: '9:16' | '16:9';
  jobId: string | null;
  variant: string | null;
  revision: string | null;
  playbackUrl: string;
  title: string;
};

const TILT_DEG = 16;
const SIDE_Z_PX = -96;
const ACTIVE_Z_PX = 36;
const SIDE_SCALE = 0.84;

export function visorSlotTransform(offset: VisorReelOffset): string {
  if (offset === 0) {
    return `translate3d(0px, 0px, calc(${ACTIVE_Z_PX}px * var(--shell-depth, 1))) rotateY(0deg) scale(1)`;
  }
  const xShift = offset < 0 ? 'calc(-108% - 24px)' : 'calc(108% + 24px)';
  const yaw = offset < 0 ? TILT_DEG : -TILT_DEG;
  return `translate3d(${xShift}, 0px, calc(${SIDE_Z_PX}px * var(--shell-depth, 1))) rotateY(calc(${yaw}deg * var(--shell-depth, 1))) scale(${SIDE_SCALE})`;
}

export function resolveCenterSlotTransform(input: {
  readonly spatialTransform: string;
  readonly flat: boolean;
  readonly dragOffset: number | null;
}): string | undefined {
  if (input.dragOffset !== null) {
    return input.flat
      ? `translateX(${input.dragOffset}px)`
      : `${input.spatialTransform} translateX(${input.dragOffset}px)`;
  }
  if (input.flat) return undefined;
  return input.spatialTransform;
}

export function computeVisorReelSlots(entries: readonly VisorEntry[], activeIndex: number): VisorReelSlot[] {
  if (entries.length === 0) return [];
  const clamped = Math.min(entries.length - 1, Math.max(0, activeIndex));
  const offsets: readonly VisorReelOffset[] = [-1, 0, 1];
  const slots: VisorReelSlot[] = [];

  for (const offset of offsets) {
    const index = clamped + offset;
    const entry = entries[index];
    if (entry === undefined) continue;
    const isActive = offset === 0;
    slots.push({
      entry,
      index,
      offset,
      mountVideo: isActive,
      posterOnly: !isActive,
      depthTier: isActive ? 'z3' : 'z1',
      spatialTransform: visorSlotTransform(offset),
    });
  }

  return slots;
}

export function resolveVisorGlowColor(entry: VisorEntry | undefined): string {
  if (entry === undefined) {
    return 'color-mix(in srgb, var(--sp-brand-pulse) 18%, transparent)';
  }
  const map = entry.source.kind === 'demo' ? entry.source.video.map : '';
  if (map.trim() === '' || resolveMapPlateId(map) === 'unknown') {
    return 'color-mix(in srgb, var(--sp-brand-pulse) 20%, transparent)';
  }
  const plate = resolveMapPlate(map);
  return `color-mix(in srgb, ${plate.accent} 26%, transparent)`;
}

export function visorCutHandoffMetadata(entry: VisorEntry): VisorCutHandoffMetadata {
  if (entry.source.kind === 'demo') {
    const { video } = entry.source;
    return {
      readyForCut: video.jobId !== undefined && video.recovered !== true && !entry.rendering && !entry.renderFailed,
      format: entry.item.format,
      jobId: video.jobId ?? null,
      variant: video.variant ?? null,
      revision: video.artifactRevision ?? null,
      playbackUrl: entry.item.playbackUrl,
      title: entry.title,
    };
  }
  return {
    readyForCut: !entry.rendering && !entry.renderFailed,
    format: entry.item.format,
    jobId: entry.item.jobId,
    variant: entry.item.variant,
    revision: null,
    playbackUrl: entry.item.playbackUrl,
    title: entry.title,
  };
}
