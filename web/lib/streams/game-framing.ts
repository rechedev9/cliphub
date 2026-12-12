import type { NormalizedRect } from '../api/streams.ts';

export const SOURCE_FRAME: NormalizedRect = { x: 0, y: 0, width: 1, height: 1 };

export function gameplayFrame(source: { width: number; height: number }, crop = SOURCE_FRAME): NormalizedRect {
  const ratio = (9 * source.height) / (16 * source.width);
  const width = Math.min(crop.width, crop.height * ratio);
  const height = Math.min(crop.height, crop.width / ratio);
  return {
    x: crop.x + (crop.width - width) / 2,
    y: crop.y + (crop.height - height) / 2,
    width,
    height,
  };
}

export function zoomGameplayFrame({ base, frame, zoom }: {
  base: NormalizedRect;
  frame: NormalizedRect;
  zoom: number;
}): NormalizedRect {
  const width = base.width / zoom;
  const height = base.height / zoom;
  return {
    x: Math.max(0, Math.min(1 - width, frame.x + (frame.width - width) / 2)),
    y: Math.max(0, Math.min(1 - height, frame.y + (frame.height - height) / 2)),
    width,
    height,
  };
}
