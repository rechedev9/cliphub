'use client';

import type { ReactNode } from 'react';
import { getDesktopSettingsBridge, type StudioPlaybackInfo } from '@/lib/desktop-settings';
import { useDesktopPlaybackInfo } from '@/lib/studio-query/use-settings';
import { Badge } from '@/components/ds/badge';
import { Surface } from '@/components/ds/surface';

const VIDEO_DECODE_LABEL: Record<Extract<StudioPlaybackInfo, { available: true }>['videoDecode'], string> = {
  'hardware-accelerated': 'Acelerada por hardware',
  'software-only': 'Solo software',
  unavailable: 'No disponible',
  unknown: 'Sin determinar',
};

export function PlaybackDiagnostics(): ReactNode {
  const bridge = getDesktopSettingsBridge();
  const playbackQuery = useDesktopPlaybackInfo();
  const info = playbackQuery.data;
  const unavailable = bridge?.getPlaybackInfo === undefined || playbackQuery.isError;

  let body: ReactNode;
  if (info?.available) {
    body = (
      <Surface level="z1" radius="card" className="divide-y divide-(--sp-hairline) overflow-hidden">
        <div className="flex items-center justify-between gap-4 px-4 py-3">
          <span className="text-[13px] text-(--sp-ink-2)">Aceleración gráfica</span>
          <Badge tone={info.hardwareAcceleration === 'enabled' ? 'success' : 'warning'}>
            {info.hardwareAcceleration === 'enabled' ? 'Activada' : 'Desactivada'}
          </Badge>
        </div>
        <div className="flex items-center justify-between gap-4 px-4 py-3">
          <span className="text-[13px] text-(--sp-ink-2)">Decodificación de vídeo</span>
          <span className="font-mono text-xs text-(--sp-ink-1)">{VIDEO_DECODE_LABEL[info.videoDecode]}</span>
        </div>
      </Surface>
    );
  } else if (info?.state === 'initializing') {
    body = (
      <Surface level="z1" radius="card" role="status" className="px-4 py-3 text-[13px] text-(--sp-ink-2)">
        El motor de vídeo todavía se está iniciando. Vuelve a abrir Ajustes en unos segundos.
      </Surface>
    );
  } else if (unavailable) {
    body = (
      <Surface level="z1" radius="card" className="px-4 py-3 text-[13px] text-(--sp-ink-2)">
        Este diagnóstico solo está disponible en una versión reciente de la app de escritorio.
      </Surface>
    );
  } else {
    body = (
      <div role="status" aria-label="Leyendo diagnóstico de reproducción" className="space-y-2">
        <div className="h-11 w-full animate-pulse rounded-[var(--sp-radius-control)] bg-(--sp-surface-elevated)" />
        <div className="h-11 w-full animate-pulse rounded-[var(--sp-radius-control)] bg-(--sp-surface-elevated)" />
      </div>
    );
  }

  return (
    <div id="playback" className="flex flex-col gap-2.5 pt-2">
      <div>
        <h3 className="text-[14px] font-semibold text-(--sp-ink-1)">Motor de vídeo</h3>
        <p className="text-xs text-(--sp-ink-2)">
          Estado general del motor incluido. Un vídeo concreto puede usar otra ruta de decodificación.
        </p>
      </div>
      {body}
    </div>
  );
}
