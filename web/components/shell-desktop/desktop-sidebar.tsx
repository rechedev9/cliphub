'use client';

import Link, { useLinkStatus } from 'next/link';
import { useRecentDrafts } from '@/lib/studio-query/use-drafts';
import { useVideos } from '@/lib/studio-query/use-videos';
import { usePathname } from 'next/navigation';
import type { ReactElement } from 'react';
import {
  ChartNoAxesCombined,
  Clapperboard,
  Film,
  HardDrive,
  House,
  MonitorPlay,
  Settings,
  Smartphone,
  UserSearch,
  type LucideIcon,
} from 'lucide-react';
import {
  FACEIT_PLAYERS_HREF,
  LONG_VIDEOS_HREF,
  RESULTS_HREF,
  SHORTS_HREF,
  STORAGE_HREF,
  STREAMS_HREF,
} from '@/lib/clips/routes';
import { DropdownMenu } from 'radix-ui';
import { NAV_SECTIONS, sectionForPath } from '@/lib/nav';
import { activeEntryId, type SidebarEntryId } from '@/lib/nav-groups';
import { cn } from '@/lib/utils';
import { DS_FOCUS_RING } from '@/components/ds/button';
import { DesktopBrandMark, DesktopWordmark } from './desktop-brand';
import { DesktopCaptureReadiness } from './desktop-capture-readiness';

type NavDestination = {
  id: SidebarEntryId;
  label: string;
  href: string;
  icon: LucideIcon;
};

const NAV_GROUPS: ReadonlyArray<readonly NavDestination[]> = [
  [
    { id: 'inicio', label: 'Inicio', href: '/inicio', icon: House },
    { id: 'mis-videos', label: 'Mis vídeos', href: RESULTS_HREF, icon: Film },
  ],
  [
    { id: 'demo-completa', label: 'Demo completa', href: LONG_VIDEOS_HREF, icon: MonitorPlay },
    { id: 'short', label: 'Short', href: SHORTS_HREF, icon: Smartphone },
    { id: 'clips-de-stream', label: 'Clips de stream', href: STREAMS_HREF, icon: Clapperboard },
  ],
  [
    { id: 'jugadores-faceit', label: 'Jugadores FACEIT', href: FACEIT_PLAYERS_HREF, icon: UserSearch },
  ],
];

const FOOTER_DESTINATIONS: readonly NavDestination[] = [
  { id: 'almacenamiento', label: 'Almacenamiento', href: STORAGE_HREF, icon: HardDrive },
  { id: 'ajustes', label: 'Ajustes', href: '/settings', icon: Settings },
];

export type DesktopSidebarProps = {
  collapsed: boolean;
  onNavigate?: () => void;
};

export function DesktopSidebar({ collapsed, onNavigate }: DesktopSidebarProps): ReactElement {
  const pathname = usePathname();
  const activeId = activeEntryId({ pathname });
  const section = sectionForPath(pathname);
  const analyzing = section?.area === 'analyze' && section.href !== FACEIT_PLAYERS_HREF;

  return (
    <aside
      data-slot="desktop-sidebar"
      data-collapsed={collapsed ? 'true' : 'false'}
      aria-label="Navegación principal"
      className={cn(
        'flex h-full shrink-0 flex-col border-r border-(--sp-hairline) bg-(--sp-surface-shell) transition-[width] duration-200 ease-out select-none',
        collapsed ? 'w-14' : 'w-56',
      )}
    >
      <div
        className={cn(
          'flex h-10 shrink-0 items-center border-b border-(--sp-hairline)',
          collapsed ? 'justify-center px-2' : 'px-3.5',
        )}
      >
        <Link
          href="/inicio"
          aria-label="Ir a Inicio"
          onClick={onNavigate}
          className={cn('inline-flex min-w-0 items-center rounded-[var(--sp-radius-control)]', DS_FOCUS_RING)}
        >
          {collapsed ? <DesktopBrandMark className="size-6" /> : <DesktopWordmark />}
        </Link>
      </div>

      <nav className="flex min-h-0 flex-1 flex-col gap-1 overflow-y-auto px-2 py-3">
        {NAV_GROUPS.map((group, groupIndex) => (
          <div
            key={group[0]?.id ?? groupIndex}
            className={cn(
              'flex flex-col gap-0.5',
              groupIndex > 0 && 'mt-2 border-t border-(--sp-hairline) pt-2.5',
            )}
          >
            {group.map((item) => (
              <SidebarLink
                key={item.id}
                item={item}
                active={activeId === item.id}
                collapsed={collapsed}
                onNavigate={onNavigate}
              />
            ))}
          </div>
        ))}
        <DropdownMenu.Root>
          <DropdownMenu.Trigger
            aria-label="Análisis"
            title="Análisis"
            className={cn(
              'flex min-h-9 items-center gap-2.5 rounded-[var(--sp-radius-control)] px-2.5 text-[13px] font-medium hover:bg-white/5',
              analyzing ? 'bg-(--sp-surface-elevated) text-(--sp-ink-1)' : 'text-(--sp-ink-2)',
              DS_FOCUS_RING,
            )}
          >
            <ChartNoAxesCombined aria-hidden className="size-4 shrink-0" />
            {!collapsed && 'Análisis'}
          </DropdownMenu.Trigger>
          <DropdownMenu.Portal>
            <DropdownMenu.Content side="right" align="start" sideOffset={10} collisionPadding={12}
              className="z-50 max-h-(--radix-dropdown-menu-content-available-height) min-w-52 overflow-y-auto rounded-xl border border-(--sp-hairline-strong) bg-(--sp-surface-elevated) p-1.5 shadow-xl">
              {NAV_SECTIONS.filter((entry) => entry.area === 'analyze' && entry.href !== FACEIT_PLAYERS_HREF).map((entry) => (
                <DropdownMenu.Item key={entry.href} asChild>
                  <Link href={entry.href} prefetch={false} onClick={onNavigate} aria-current={entry === section ? 'page' : undefined}
                    className="block rounded-md px-3 py-2 text-[13px] text-(--sp-ink-2) outline-none aria-[current=page]:bg-white/10 focus:bg-white/10 focus:text-(--sp-ink-1)">
                    {entry.label}
                  </Link>
                </DropdownMenu.Item>
              ))}
            </DropdownMenu.Content>
          </DropdownMenu.Portal>
        </DropdownMenu.Root>
      </nav>

      <div className="flex shrink-0 flex-col gap-2 border-t border-(--sp-hairline) px-2 py-2.5">
        <div className="flex flex-col gap-0.5">
          {FOOTER_DESTINATIONS.map((item) => (
            <SidebarLink
              key={item.id}
              item={item}
              active={activeId === item.id}
              collapsed={collapsed}
              onNavigate={onNavigate}
            />
          ))}
        </div>
        <DesktopCaptureReadiness collapsed={collapsed} />
      </div>
    </aside>
  );
}

function SidebarLink({
  item,
  active,
  collapsed,
  onNavigate,
}: {
  item: NavDestination;
  active: boolean;
  collapsed: boolean;
  onNavigate?: () => void;
}): ReactElement {
  const Icon = item.icon;
  return (
    <Link
      href={item.href}
      title={collapsed ? item.label : undefined}
      aria-label={collapsed ? item.label : undefined}
      aria-current={active ? 'page' : undefined}
      onClick={onNavigate}
      className={cn(
        'relative flex h-9 items-center gap-2.5 rounded-[var(--sp-radius-control)] text-[13px] font-medium transition-colors duration-150',
        collapsed ? 'mx-auto w-9 justify-center px-0' : 'px-2.5',
        active
          ? 'bg-(--sp-surface-elevated) text-(--sp-ink-1) shadow-(--sp-rim-light-subtle)'
          : 'text-(--sp-ink-2) hover:bg-white/5 hover:text-(--sp-ink-1)',
        DS_FOCUS_RING,
      )}
    >
      {active && !collapsed ? (
        <span
          aria-hidden
          className="absolute top-2 bottom-2 left-0 w-0.5 rounded-r bg-(--sp-brand-pulse)"
        />
      ) : null}
      <Icon
        aria-hidden
        className={cn('size-4 shrink-0 stroke-[1.7]', active ? 'text-(--sp-ink-1)' : 'text-(--sp-ink-3)')}
      />
      {collapsed ? (
        <span className="sr-only">{item.label}</span>
      ) : (
        <span className="min-w-0 flex-1 truncate">{item.label}</span>
      )}
      {item.id === 'mis-videos' && !collapsed ? <LibraryCounts /> : null}
      <LinkPendingBar />
    </Link>
  );
}

function LibraryCounts(): ReactElement {
  const count = useRecentDrafts('all').data?.length ?? 0;
  const errors = useVideos().data?.filter((video) => video.status === 'failed').length ?? 0;
  return (
    <span className="flex items-center gap-1 font-mono text-xs tabular-nums">
      {count > 0 && <span title="Borradores" aria-label={count === 1 ? '1 borrador' : count + ' borradores'} className="rounded-md bg-white/10 px-1.5">{count}</span>}
      {errors > 0 && <span title="Con errores" aria-label={errors + ' con errores'} className="text-(--sp-warning)">! {errors}</span>}
    </span>
  );
}

function LinkPendingBar(): ReactElement | null {
  const { pending } = useLinkStatus();
  return pending ? (
    <span
      aria-hidden
      className="absolute inset-x-1 bottom-0.5 h-0.5 overflow-hidden rounded-full bg-white/15 after:block after:h-full after:w-1/3 after:animate-nav-pending after:bg-(--sp-cta-bg)"
    />
  ) : null;
}
