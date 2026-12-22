import type { ReactElement } from 'react';
import { Clapperboard } from 'lucide-react';
import { MapCover } from '@/components/brand/map-cover';
import { Surface } from '@/components/ds/surface';

const intros = {
  stream: {
    Icon: Clapperboard,
    label: 'Twitch · YouTube · Kick · MP4',
    map: 'de_nuke',
    steps: [
      { step: '01', title: 'Pega un VOD, clip o MP4', detail: 'Importa directo desde tu PC o desde Twitch, YouTube y Kick.' },
      { step: '02', title: 'Selecciona los mejores momentos', detail: 'Detectamos jugadas y picos de voz o marcas los tramos a mano.' },
      { step: '03', title: 'Ajusta encuadre y guarda', detail: 'Exporta Shorts verticales con cámara o un resumen horizontal.' },
    ],
  },
} as const;

export function CreationIntro({
  format, title, description,
}: {
  format: 'stream';
  title: string;
  description: string;
}): ReactElement {
  const { Icon, label, map, steps } = intros[format];

  return (
    <div className="flex flex-col gap-4">
      <Surface level="z2" className="relative isolate flex min-h-56 flex-col justify-end overflow-hidden p-6">
        <div className="absolute inset-0 -z-10">
          <MapCover map={map} />
          <div className="absolute inset-0 bg-linear-to-r from-black/95 via-black/80 to-black/20" />
        </div>
        <div className="mb-4 flex items-center gap-2 text-xs font-medium text-white">
          <Icon aria-hidden className="size-4 text-(--sp-brand-pulse)" />
          {label}
        </div>
        <h2 className="text-xl font-semibold tracking-tight text-white">{title}</h2>
        <p className="mt-1.5 max-w-md text-[13px] leading-relaxed text-white/90">{description}</p>
      </Surface>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        {steps.map((item) => (
          <Surface key={item.step} level="z2" className="flex flex-col gap-1.5 p-4">
            <div className="flex items-center gap-2">
              <span className="font-mono text-xs text-(--sp-ink-3) tabular-nums">{item.step}</span>
              <h3 className="text-[13px] font-semibold text-(--sp-ink-1)">{item.title}</h3>
            </div>
            <p className="text-xs leading-relaxed text-(--sp-ink-2)">{item.detail}</p>
          </Surface>
        ))}
      </div>
    </div>
  );
}
