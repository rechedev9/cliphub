import type { ReactElement } from 'react';
import { Clapperboard, MonitorPlay, Smartphone } from 'lucide-react';
import { MapCover } from '@/components/brand/map-cover';
import { Surface } from '@/components/ds/surface';
import type { ProduceFormat } from '@/lib/clips/routes';

const intros = {
  short: { Icon: Smartphone, label: 'Vertical · 9:16', map: 'de_ancient' },
  full: { Icon: MonitorPlay, label: 'Panorámico · 16:9', map: 'de_mirage' },
  stream: { Icon: Clapperboard, label: 'Twitch · YouTube · Kick · MP4', map: 'de_nuke' },
};

export function CreationIntro({
  format, title, description,
}: {
  format: ProduceFormat | 'stream';
  title: string;
  description: string;
}): ReactElement {
  const { Icon, label, map } = intros[format];

  return (
    <Surface level="z2" className="relative isolate flex min-h-52 flex-col justify-end overflow-hidden p-6">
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
  );
}
