'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import type { ReactElement } from 'react';
import { CircleHelp } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { SidebarTrigger } from '@/components/ui/sidebar';
import { openAppTour } from '@/lib/app-tour-state';
import { AppUpdateControl } from '@/components/shell/app-update-control';
import { GlobalSearch } from '@/components/shell/global-search';
import { JobTransport } from '@/components/shell/job-transport';
import { ThemeMenu } from '@/components/shell/theme-menu';
import { useCurrentRouteTitle } from '@/components/shell/route-title';
import { FULL_SERIES_SEGMENT, LONG_VIDEOS_HREF, RESULTS_HREF, SHORTS_HREF } from '@/lib/clips/routes';
import { editionSectionForPath } from '@/lib/edition';
import { currentEdition } from '@/lib/edition-routes';
import { prettyMapName } from '@/lib/format';
import { isToolPage, type NavSection } from '@/lib/nav';
import { BRAND_NAME } from '@/lib/product-name';

const TRAIL = {
  newShort: 'Nuevo Short',
  newFull: 'Nueva demo completa',
  publish: 'Preparar publicación',
  series: 'Serie',
} as const;

/** Short series live outside /shorts; Demo completa series live under /videos-largos/serie. */
const SERIES_PREFIX = '/series/';

// Full-inset ceiling: own padding, no max-w, opaque and flat (no backdrop-blur).
const WEB_STATIC_SECTIONS: Readonly<Record<string, { label: string; href: string }>> = {
  '/importar': { label: 'Importar demos', href: '/importar' },
  '/equipo': { label: 'Mi espacio', href: '/equipo' },
  '/cuenta': { label: 'Cuenta', href: '/cuenta' },
  '/descargar': { label: 'Descargar Studio', href: '/descargar' },
};

function webStaticSection(pathname: string): { label: string; href: string } | null {
  for (const [prefix, entry] of Object.entries(WEB_STATIC_SECTIONS)) {
    if (pathname === prefix || pathname.startsWith(`${prefix}/`)) return entry;
  }
  return null;
}

export function CommandStrip(): ReactElement {
  const pathname = usePathname();
  const edition = currentEdition();
  const section = editionSectionForPath(pathname, edition);
  const staticSection = section === null && edition === 'web' ? webStaticSection(pathname) : null;
  const activeSection = section ?? staticSection;
  const routeTitle = useCurrentRouteTitle();
  const trail = routeTitle ?? trailForPath(pathname, section);
  const showTrail = !isToolPage(pathname);

  return (
    <header
      data-slot="shell-strip"
      className="shell-strip sticky top-0 z-30 flex h-(--shell-strip-height) shrink-0 items-center gap-2 px-2 sm:gap-3 sm:px-3 print:hidden"
    >
      <SidebarTrigger
        className="size-8 shrink-0 text-fg-2 hover:text-fg-1"
        title="Barra lateral · Ctrl/⌘ B"
      />

      {/* 6px inside the label, 14px across the level break, so the breadcrumb
          reads as two levels. */}
      {showTrail ? (
        <nav aria-label="Ruta actual" className="flex min-w-0 items-baseline gap-1.5">
          {activeSection === null ? (
            <span className="flex min-w-0 items-baseline gap-1.5 truncate text-body-sm font-semibold text-fg-1">
              <span aria-hidden className="text-slash">
                /
              </span>
              {BRAND_NAME}
            </span>
          ) : (
            <Link
              href={activeSection.href}
              aria-current={trail === null ? 'page' : undefined}
              className="flex min-w-0 items-baseline gap-1.5 truncate rounded-sm text-body-sm font-semibold text-fg-1 underline-offset-4 hover:underline"
            >
              <span aria-hidden className="text-slash">
                /
              </span>
              {activeSection.label}
            </Link>
          )}
          {trail === null ? null : (
            <>
              <span className="shrink-0 px-1 text-fg-4" aria-hidden>
                ›
              </span>
              <span title={trail} className="max-w-[32ch] truncate text-body-sm text-fg-2">
                {trail}
              </span>
            </>
          )}
        </nav>
      ) : null}

      <div className="ml-auto flex shrink-0 items-center gap-2">
        <GlobalSearch />
        <JobTransport />
        <Button
          type="button"
          variant="ghost"
          size="sm"
          data-testid="app-tour-trigger"
          aria-label={`Abrir la guía de ${BRAND_NAME}`}
          title={`Guía de ${BRAND_NAME}`}
          className="text-fg-2 hover:text-fg-1 max-sm:w-8 max-sm:px-0"
          onClick={() => openAppTour(0)}
        >
          <CircleHelp aria-hidden />
          <span className="max-sm:sr-only">Guía</span>
        </Button>
        <ThemeMenu />
        <AppUpdateControl />
      </div>
    </header>
  );
}

// Screen names for the creation flows and Mis vídeos; other sections show a readable nested segment.
function trailForPath(pathname: string, section: NavSection | null): string | null {
  if (section === null) return null;
  if (pathname.startsWith(SERIES_PREFIX)) return TRAIL.series;
  // Player sheets live outside their section's path; a sheet names itself once it loads.
  if (!pathname.startsWith(section.href)) return null;
  const rest = pathname.slice(section.href.length).replace(/^\/+|\/+$/g, '');
  if (rest === '') return null;
  const segments = rest.split('/');
  if (section.href === '/streams') return 'Editar stream';
  if (section.href === '/lineups') return prettyMapName(decodeURIComponent(segments[0] ?? ''));
  if (section.href === SHORTS_HREF) return TRAIL.newShort;
  if (section.href === LONG_VIDEOS_HREF) return segments[0] === FULL_SERIES_SEGMENT ? TRAIL.series : TRAIL.newFull;
  if (section.href === RESULTS_HREF && segments[1] === 'publicar') return TRAIL.publish;
  // Any other segment is a record id: the record names itself once it loads, never the raw id.
  return SEGMENT_LABEL[decodeURIComponent(segments[0] ?? '')] ?? null;
}

// Static sub-routes read as screen names, not URL slugs.
const SEGMENT_LABEL: Readonly<Record<string, string>> = {
  pro: 'Públicas',
  series: 'Series',
  faceit: 'FACEIT',
  lineups: 'Lineups',
  prep: 'Preparar rival',
};
