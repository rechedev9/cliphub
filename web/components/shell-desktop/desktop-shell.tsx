'use client';

import { useCallback, useEffect, useState, type ReactElement, type ReactNode } from 'react';
import { Tooltip as TooltipPrimitive } from 'radix-ui';
import { SIDEBAR_COOKIE_MAX_AGE, SIDEBAR_COOKIE_NAME } from '@/components/shell/shell-cookies';
import { RouteFrame } from '@/components/shell/route-frame';
import { DesktopSidebar } from './desktop-sidebar';
import { DesktopTopbar } from './desktop-topbar';

const AUTO_COLLAPSE_QUERY = '(max-width: 1199px)';

export type DesktopShellProps = {
  defaultSidebarOpen: boolean;
  children: ReactNode;
};

export function DesktopShell({ defaultSidebarOpen, children }: DesktopShellProps): ReactElement {
  const [userOpen, setUserOpen] = useState(defaultSidebarOpen);
  const [forcedCollapsed, setForcedCollapsed] = useState(false);

  useEffect(() => {
    const query = window.matchMedia(AUTO_COLLAPSE_QUERY);
    const sync = (): void => setForcedCollapsed(query.matches);
    sync();
    query.addEventListener('change', sync);
    return () => query.removeEventListener('change', sync);
  }, []);

  const collapsed = forcedCollapsed || !userOpen;

  const toggleSidebar = useCallback(() => {
    const nextOpen = collapsed;
    setForcedCollapsed(false);
    setUserOpen(nextOpen);
    document.cookie = `${SIDEBAR_COOKIE_NAME}=${nextOpen}; path=/; max-age=${SIDEBAR_COOKIE_MAX_AGE}`;
  }, [collapsed]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent): void => {
      if ((event.ctrlKey || event.metaKey) && !event.altKey && event.key.toLowerCase() === 'b') {
        event.preventDefault();
        toggleSidebar();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [toggleSidebar]);

  return (
    <TooltipPrimitive.Provider delayDuration={0}>
      <div data-slot="desktop-shell" className="flex min-h-dvh w-full bg-(--sp-canvas) text-(--sp-ink-1)">
        <div className="sticky top-0 h-dvh shrink-0 print:hidden">
          <DesktopSidebar collapsed={collapsed} />
        </div>

        <div className="flex min-w-0 flex-1 flex-col">
          <DesktopTopbar onToggleSidebar={toggleSidebar} />
          <main className="@container/content mr-auto w-full max-w-[1440px] flex-1 px-(--shell-gutter) py-5 [&:has([data-produce-workspace])]:max-w-none [&:has([data-produce-workspace])]:px-6 [&:has([data-produce-workspace])]:py-4">
            <RouteFrame>{children}</RouteFrame>
          </main>
        </div>
      </div>
    </TooltipPrimitive.Provider>
  );
}
