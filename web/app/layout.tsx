import './globals.css';
import { connection } from 'next/server';
import { studioLanguage } from '@/lib/studio-language';
import type { Metadata } from 'next';
import type { ReactElement, ReactNode } from 'react';
import { IBM_Plex_Mono, IBM_Plex_Sans, Inter, Saira } from 'next/font/google';
import { DENSITY_BOOT_SCRIPT } from '@/lib/density';
import { Toaster } from '@/components/ui/sonner';
import { ServiceWorkerCleanup } from '@/components/shell/service-worker-cleanup';
import { StudioThemeProvider } from '@/components/shell/theme-provider';
import { WindowActivityPolicy } from '@/components/shell/window-activity-policy';
import { DesktopPerformance } from '@/components/shell/desktop-performance';
import { DesktopErrors } from '@/components/shell/desktop-errors';
import { WebMCPNavigation } from '@/components/shell/webmcp-navigation';
import { DemoBanner } from '@/components/clipmind/demo-banner';
import { currentEdition } from '@/lib/edition-routes';
import { BRAND_NAME } from '@/lib/product-name';
import { cn } from '@/lib/utils';

const inter = Inter({
  subsets: ['latin'],
  weight: ['400', '500', '600', '700'],
  variable: '--font-inter',
});

const saira = Saira({
  subsets: ['latin'],
  weight: ['400', '500', '600', '700'],
  variable: '--font-saira',
});

const plexSans = IBM_Plex_Sans({
  subsets: ['latin'],
  weight: ['400', '500', '600', '700'],
  variable: '--font-plex-sans',
});

const plexMono = IBM_Plex_Mono({
  subsets: ['latin'],
  weight: ['400', '500', '600'],
  variable: '--font-plex-mono',
});

export const metadata: Metadata = {
  title: { default: BRAND_NAME, template: `%s · ${BRAND_NAME}` },
  description: 'Crea vídeos y analiza tus demos de CS2 en tu propio equipo.',
};

const TOAST_OFFSET = { bottom: '5.5rem', right: '1rem' };
const TOAST_MOBILE_OFFSET = { bottom: '5.5rem' };

const DESKTOP_FONT_VARS = `${inter.variable} ${plexMono.variable}`;
const WEB_FONT_VARS = `${saira.variable} ${plexSans.variable} ${plexMono.variable}`;

export default async function RootLayout({ children }: { children: ReactNode }): Promise<ReactElement> {
  const edition = currentEdition();
  const isDesktop = edition === 'desktop';
  if (isDesktop) await connection();

  return (
    <html
      lang={studioLanguage()}
      data-edition={edition}
      className={cn(isDesktop ? DESKTOP_FONT_VARS : WEB_FONT_VARS, isDesktop && 'dark')}
      data-window-activity="active"
      suppressHydrationWarning
    >
      <head>
        {isDesktop ? null : <script id="density-boot" dangerouslySetInnerHTML={{ __html: DENSITY_BOOT_SCRIPT }} />}
      </head>
      <body className="bg-background text-foreground antialiased">
        <StudioThemeProvider forcedTheme={isDesktop ? 'dark' : undefined}>
          <ServiceWorkerCleanup />
          <WindowActivityPolicy />
          <DesktopPerformance />
          <DesktopErrors />
          <WebMCPNavigation />
          {isDesktop ? null : <DemoBanner />}
          {children}
          <Toaster position="bottom-right" offset={TOAST_OFFSET} mobileOffset={TOAST_MOBILE_OFFSET} />
        </StudioThemeProvider>
      </body>
    </html>
  );
}
