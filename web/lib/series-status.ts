import type { VideoStatus } from './api/types.ts';

const SERIES_ID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isSeriesId(value: string): boolean {
  return SERIES_ID_RE.test(value);
}

export function seriesTitle(mapCount: number): string {
  return mapCount === 1 ? 'Serie de 1 mapa' : `Serie de ${mapCount} mapas`;
}

const SERIES_REEL_STATES: Record<VideoStatus, { label: string; active: boolean }> = {
  queued: { label: 'vídeo en cola', active: true },
  recording: { label: 'grabando vídeo', active: true },
  composing: { label: 'montando vídeo', active: true },
  ready: { label: 'vídeo listo', active: false },
  failed: { label: 'vídeo fallido', active: false },
};

export function seriesReelLabel(status: VideoStatus): string {
  return SERIES_REEL_STATES[status].label;
}

export function seriesReelIsActive(status: VideoStatus): boolean {
  return SERIES_REEL_STATES[status].active;
}
