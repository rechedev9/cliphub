'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import type { ReactElement } from 'react';
import { CircleHelp, Sparkles, Languages, PanelLeft } from 'lucide-react';
import { openAppTour } from '@/lib/app-tour-state';
import { getDesktopSettingsBridge } from '@/lib/desktop-settings';
import { showInstalledReleaseNotes } from '@/lib/release-notes-state';
import { FULL_SERIES_SEGMENT, LONG_VIDEOS_HREF, RESULTS_HREF, SHORTS_HREF } from '@/lib/clips/routes';
import { editionSectionForPath } from '@/lib/edition';
import { prettyMapName } from '@/lib/format';
import type { NavSection } from '@/lib/nav';
import { BRAND_NAME } from '@/lib/product-name';
import { studioText } from '@/lib/studio-language';
import { cn } from '@/lib/utils';
import { useCurrentRouteTitle } from '@/components/shell/route-title';
import { DS_FOCUS_RING } from '@/components/ds/button';
import { DesktopCommandPalette } from './desktop-command-palette';
import { DesktopJobPill } from './desktop-job-pill';
import { DesktopUpdateControl } from './desktop-update-control';

const TRAIL = {
  newShort: 'Nuevo Short',
  newFull: 'Nueva demo completa',
  publish: 'Preparar publicación',
  series: 'Serie',
} as const;

const SERIES_PREFIX = '/series/';

const SEGMENT_LABEL: Readonly<Record<string, string>> = {
  pro: 'Públicas',
  series: 'Series',
  faceit: 'FACEIT',
  lineups: 'Lineups',
  prep: 'Preparar rival',
};

function trailForPath(pathname: string, section: NavSection | null): string | null {
  if (section === null) return null;
  if (pathname.startsWith(SERIES_PREFIX)) return TRAIL.series;
  if (!pathname.startsWith(section.href)) return null;
  const rest = pathname.slice(section.href.length).replace(/^\/+|\/+$/g, '');
  if (rest === '') return null;
  const segments = rest.split('/');
  if (section.href === '/streams') return segments[1] === 'resumen' ? 'Resumen' : 'Editar stream';
  if (section.href === '/lineups') return prettyMapName(decodeURIComponent(segments[0] ?? ''));
  if (section.href === SHORTS_HREF) return TRAIL.newShort;
  if (section.href === LONG_VIDEOS_HREF) return segments[0] === FULL_SERIES_SEGMENT ? TRAIL.series : TRAIL.newFull;
  if (section.href === RESULTS_HREF && segments[1] === 'publicar') return TRAIL.publish;
  return SEGMENT_LABEL[decodeURIComponent(segments[0] ?? '')] ?? null;
}

export type DesktopTopbarProps = {
  onToggleSidebar: () => void;
};

export function DesktopTopbar({ onToggleSidebar }: DesktopTopbarProps): ReactElement {
  const languageLabel = studioText('Idioma / Language', 'Language', 'Язык / Language', 'Idioma / Language');
  const pathname = usePathname();
  const section = editionSectionForPath(pathname, 'desktop');
  const routeTitle = useCurrentRouteTitle();
  const trail = routeTitle ?? trailForPath(pathname, section);

  return (
    <header
      data-slot="desktop-topbar"
      className="sticky top-0 z-30 flex h-10 shrink-0 items-center gap-2 border-b border-(--sp-hairline) bg-(--sp-surface-shell) px-3 print:hidden"
    >
      <button
        type="button"
        onClick={onToggleSidebar}
        aria-label="Mostrar u ocultar barra lateral"
        title="Barra lateral · Ctrl B"
        className={cn(
          'inline-flex size-7 shrink-0 items-center justify-center rounded-[var(--sp-radius-control)] text-(--sp-ink-2) transition-colors hover:bg-(--sp-surface-elevated) hover:text-(--sp-ink-1)',
          DS_FOCUS_RING,
        )}
      >
        <PanelLeft aria-hidden className="size-4" />
      </button>

      <nav aria-label="Ruta actual" className="flex min-w-0 items-center gap-1.5 text-[13px]">
        {section === null ? (
          <span className="truncate font-medium text-(--sp-ink-1)">{BRAND_NAME}</span>
        ) : (
          <Link
            href={section.href}
            aria-current={trail === null ? 'page' : undefined}
            className={cn(
              'truncate rounded-sm font-medium text-(--sp-ink-1) hover:underline hover:underline-offset-4',
              DS_FOCUS_RING,
            )}
          >
            {section.label}
          </Link>
        )}
        {trail ? (
          <>
            <span aria-hidden className="shrink-0 text-(--sp-ink-3)">
              ›
            </span>
            <span title={trail} className="max-w-[32ch] truncate text-(--sp-ink-2)">
              {trail}
            </span>
          </>
        ) : null}
      </nav>

      <div className="ml-auto flex shrink-0 items-center gap-2">
        <DesktopCommandPalette />
        <DesktopJobPill />
        <button
          type="button"
          data-testid="release-notes-trigger"
          aria-label="Ver las novedades"
          title="Novedades"
          onClick={() => void showInstalledReleaseNotes(getDesktopSettingsBridge()).catch(() => undefined)}
          className={cn(
            'inline-flex size-7 shrink-0 items-center justify-center rounded-[var(--sp-radius-control)] text-(--sp-ink-2) transition-colors hover:bg-(--sp-surface-elevated) hover:text-(--sp-ink-1)',
            DS_FOCUS_RING,
          )}
        >
          <Sparkles aria-hidden className="size-4" />
        </button>
        <button
          type="button"
          data-testid="app-tour-trigger"
          aria-label={`Abrir la guía de ${BRAND_NAME}`}
          title={`Guía de ${BRAND_NAME}`}
          onClick={() => openAppTour(0)}
          className={cn(
            'inline-flex size-7 shrink-0 items-center justify-center rounded-[var(--sp-radius-control)] text-(--sp-ink-2) transition-colors hover:bg-(--sp-surface-elevated) hover:text-(--sp-ink-1)',
            DS_FOCUS_RING,
          )}
        >
          <CircleHelp aria-hidden className="size-4" />
        </button>
        <Link
          href="/settings#language"
          title={languageLabel}
          aria-label={languageLabel}
          className={cn(
            'inline-flex size-7 shrink-0 items-center justify-center rounded-[var(--sp-radius-control)] text-(--sp-ink-2) hover:bg-(--sp-surface-elevated) hover:text-(--sp-ink-1)',
            DS_FOCUS_RING,
          )}
        >
          <Languages aria-hidden className="size-4" />
        </Link>
        <DesktopUpdateControl />
      </div>
    </header>
  );
}
