import { cookies } from 'next/headers';
import type { CSSProperties, ReactElement, ReactNode } from 'react';
import { SidebarInset } from '@/components/ui/sidebar';
import { TooltipProvider } from '@/components/ui/tooltip';
import { ShellSidebarProvider } from '@/components/shell/shell-sidebar-provider';
import { AppTour } from '@/components/onboarding/app-tour';
import { AppSidebar } from '@/components/shell/app-sidebar';
import { CommandStrip } from '@/components/shell/command-strip';
import { RouteFrame } from '@/components/shell/route-frame';
import { RouteTitleProvider } from '@/components/shell/route-title';
import { ShellActivityMonitor } from '@/components/shell/shell-activity-monitor';
import { DesktopNavigation } from '@/components/shell/desktop-navigation';
import { TelemetryNotice } from '@/components/shell/telemetry-notice';
import { SIDEBAR_COOKIE_NAME } from '@/components/shell/shell-cookies';
import { DesktopShell } from '@/components/shell-desktop/desktop-shell';
import { StudioProviders, StudioQueryProvider } from '@/components/providers/studio-activity-provider';
import { currentEdition } from '@/lib/edition-routes';

const SHELL_VARS: CSSProperties & { '--sidebar-width': string } = { '--sidebar-width': '224px' };

export default async function AppLayout({ children }: { children: ReactNode }): Promise<ReactElement> {
  const jar = await cookies();
  const sidebarOpen = jar.get(SIDEBAR_COOKIE_NAME)?.value !== 'false';

  if (currentEdition() === 'desktop') {
    return (
      <StudioProviders>
        <RouteTitleProvider>
          <DesktopNavigation />
          <TelemetryNotice />
          <AppTour />
          <TooltipProvider>
            <DesktopShell defaultSidebarOpen={sidebarOpen}>{children}</DesktopShell>
          </TooltipProvider>
        </RouteTitleProvider>
      </StudioProviders>
    );
  }

  return (
    <StudioQueryProvider>
      <ShellSidebarProvider defaultOpen={sidebarOpen} style={SHELL_VARS}>
        <ShellActivityMonitor />
        <DesktopNavigation />
        <TelemetryNotice />
        <AppTour />
        <AppSidebar />
        <SidebarInset>
          <RouteTitleProvider>
            <CommandStrip />
            <main className="@container/content mr-auto w-full max-w-[1440px] flex-1 px-(--shell-gutter) py-4 [&:has([data-produce-workspace])]:max-w-none [&:has([data-produce-workspace])]:px-6 [&:has([data-produce-workspace])]:py-4 [&:has([data-replay-workspace])]:max-w-none [&:has([data-replay-workspace])]:px-3 [&:has([data-replay-workspace])]:py-3 [&:has([data-map-viewers])]:max-w-none [&:has([data-map-viewers])]:px-3 [&:has([data-map-viewers])]:py-3">
              <RouteFrame>{children}</RouteFrame>
            </main>
          </RouteTitleProvider>
        </SidebarInset>
      </ShellSidebarProvider>
    </StudioQueryProvider>
  );
}
