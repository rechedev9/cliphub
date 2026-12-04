import { LONG_VIDEOS_HREF } from './clips/routes.ts';
import { isPathAvailable, type Edition } from './edition-routes.ts';

export type ReleaseNoteCategory = 'new' | 'improved' | 'fixed';

export interface ReleaseNoteLink {
  readonly href: string;
  readonly label: string;
}

export interface ReleaseNoteItem {
  readonly category: ReleaseNoteCategory;
  readonly title: string;
  readonly detail: string;
  readonly editions?: readonly Edition[];
  readonly link?: ReleaseNoteLink;
}

export interface ReleaseNoteEntry {
  readonly version: string;
  readonly date: string;
  readonly headline: string;
  readonly summary?: string;
  readonly silent?: boolean;
  readonly items: readonly ReleaseNoteItem[];
}

export const RELEASE_NOTES_TITLE = 'Novedades de ClipHub';

export const RELEASE_NOTES: readonly ReleaseNoteEntry[] = [
  {
    version: '5.37.0',
    date: '2026-04-20',
    headline: 'HUD Tournament, renders más rápidos y soporte AMD AMF',
    summary:
      'Esta versión estrena el HUD de torneo para demos completas, acelera los renders y amplía la aceleración por hardware.',
    items: [
      {
        category: 'new',
        title: 'HUD Tournament para Demo completa',
        detail:
          'Nuevo marcador de retransmisión con plantillas laterales de ambos equipos para presentar tus demos completas con estética de torneo.',
        editions: ['desktop'],
        link: {
          href: LONG_VIDEOS_HREF,
          label: 'Probar Demo completa',
        },
      },
      {
        category: 'improved',
        title: 'Renders hasta un 30 % más rápidos',
        detail:
          'Optimización del pipeline de vídeo para reducir los tiempos de renderizado tanto en Shorts como en Demo completa.',
        editions: ['desktop'],
      },
      {
        category: 'new',
        title: 'Codificación por hardware AMD AMF',
        detail:
          'Ahora ClipHub aprovecha AMD AMF automáticamente para acelerar los renders cuando el PC no dispone de NVENC.',
        editions: ['desktop'],
      },
      {
        category: 'fixed',
        title: 'Cierre limpio y actualizaciones con estado visible',
        detail:
          'Los procesos de grabación y render se detienen de forma limpia, y el estado de las actualizaciones permanece siempre visible.',
        editions: ['desktop'],
      },
      {
        category: 'improved',
        title: 'Novedades al actualizar',
        detail:
          'Ahora al abrir tras una nueva versión ves directamente los cambios incluidos en lugar de la guía inicial.',
        editions: ['desktop', 'web'],
      },
    ],
  },
  {
    version: '5.36.0',
    date: '2026-04-12',
    headline: 'Ajustes en demos de una ronda y estabilidad del editor',
    items: [
      {
        category: 'fixed',
        title: 'Demos completas de una sola ronda',
        detail:
          'Una demo completa de una sola ronda termina justo al acabar la ronda, sin añadir el marcador final.',
        editions: ['desktop'],
      },
      {
        category: 'improved',
        title: 'Estabilidad en análisis y biblioteca',
        detail:
          'Mejoras de estabilidad en el pipeline de análisis y en la biblioteca de partidas.',
        editions: ['desktop', 'web'],
      },
    ],
  },
];

export function releaseNotesForEdition(edition: Edition): readonly ReleaseNoteEntry[] {
  const filtered: ReleaseNoteEntry[] = [];
  for (const entry of RELEASE_NOTES) {
    const items: ReleaseNoteItem[] = [];
    for (const item of entry.items) {
      if (item.editions !== undefined && !item.editions.includes(edition)) continue;
      if (item.link !== undefined && !isPathAvailable(item.link.href, edition)) {
        items.push({
          category: item.category,
          title: item.title,
          detail: item.detail,
          ...(item.editions !== undefined ? { editions: item.editions } : {}),
        });
        continue;
      }
      items.push(item);
    }
    if (items.length > 0) {
      filtered.push({ ...entry, items });
    }
  }
  return filtered;
}

export function findReleaseNote(
  version: string,
  entries: readonly ReleaseNoteEntry[] = RELEASE_NOTES,
): ReleaseNoteEntry | null {
  const normalized = version.trim().replace(/^v/i, '');
  if (normalized === '') return null;
  return entries.find((entry) => entry.version === normalized) ?? null;
}

const CATEGORY_LABELS: Record<ReleaseNoteCategory, string> = {
  new: 'Novedad',
  improved: 'Mejora',
  fixed: 'Corrección',
};

export function releaseNoteCategoryLabel(category: ReleaseNoteCategory): string {
  return CATEGORY_LABELS[category];
}
