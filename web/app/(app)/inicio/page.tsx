import Link from 'next/link';
import type { ReactElement } from 'react';
import { ArrowRight, Clapperboard, MonitorPlay, Smartphone, type LucideIcon } from 'lucide-react';
import { StudioPageHeader } from '@/components/studio/page-header';
import { LONG_VIDEOS_HREF, SHORTS_HREF, STREAMS_HREF } from '@/lib/clips/routes';
import { FLOW_HOME_DESCRIPTION, FLOW_HOME_TITLE, FLOW_PRODUCE_CTA, FLOW_TITLE } from '@/lib/produce/copy';
import { cn } from '@/lib/utils';

type FormatCard = {
  href: string;
  name: string;
  title: string;
  description: string;
  cta: string;
  icon: LucideIcon;
  tile: string;
};

const FORMAT_CARDS: readonly FormatCard[] = [
  {
    href: LONG_VIDEOS_HREF,
    name: FLOW_TITLE.full,
    title: FLOW_HOME_TITLE.full,
    description: FLOW_HOME_DESCRIPTION.full,
    cta: FLOW_PRODUCE_CTA.full.first,
    icon: MonitorPlay,
    tile: 'bg-format-full text-format-full-foreground',
  },
  {
    href: SHORTS_HREF,
    name: FLOW_TITLE.short,
    title: FLOW_HOME_TITLE.short,
    description: FLOW_HOME_DESCRIPTION.short,
    cta: FLOW_PRODUCE_CTA.short.first,
    icon: Smartphone,
    tile: 'bg-format-short text-format-short-foreground',
  },
  {
    href: STREAMS_HREF,
    name: 'Clips de stream',
    title: 'Tu directo, en Shorts',
    description: 'Pega el enlace de un stream o sube el vídeo y recorta sus mejores momentos en Shorts verticales.',
    cta: 'Recortar un stream',
    icon: Clapperboard,
    tile: 'bg-format-stream text-format-stream-foreground',
  },
];

export default function HomePage(): ReactElement {
  return (
    <div className="measure-work flex flex-col gap-7.5">
      <StudioPageHeader
        title="¿Qué quieres crear hoy?"
        description="Elige un formato. Todos empiezan con una demo o un stream de CS2 y acaban en un vídeo listo para subir."
      />
      <ul className="grid gap-4 md:grid-cols-3">
        {FORMAT_CARDS.map((card) => (
          <li key={card.href}>
            <Link
              href={card.href}
              className="group flex h-full flex-col gap-4 rounded-lg border border-border bg-card p-6 transition-colors duration-(--dur-instant) ease-standard hover:border-fg-4 hover:bg-sidebar-accent focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-hidden"
            >
              <span className={cn('flex size-12 items-center justify-center rounded-md', card.tile)}>
                <card.icon aria-hidden className="size-6 stroke-[1.5]" />
              </span>
              <span className="flex flex-col gap-1">
                <span className="[font-size:var(--text-meta)] font-semibold tracking-widest text-fg-3 uppercase">{card.name}</span>
                <span className="text-xl font-semibold text-fg-1">{card.title}</span>
              </span>
              <span className="flex-1 text-fg-2">{card.description}</span>
              <span className="inline-flex items-center gap-2 font-semibold text-fg-1">
                {card.cta}
                <ArrowRight aria-hidden className="size-4 transition-transform duration-(--dur-instant) ease-standard group-hover:translate-x-0.5" />
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}
