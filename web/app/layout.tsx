import './globals.css';
import type { Metadata } from 'next';
import type { ReactElement, ReactNode } from 'react';
import { IBM_Plex_Mono, IBM_Plex_Sans, Saira } from 'next/font/google';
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

// Saira is the UI face (EDGE's wide technical sans); Plex Sans stays for figures.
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
  // Segments set their own `title` and land as "Partidas · <brand name>".
  title: { default: BRAND_NAME, template: `%s · ${BRAND_NAME}` },
  description: 'Crea vídeos y analiza tus demos de CS2 en tu propio equipo.',
};

const TOAST_OFFSET = { bottom: '5.5rem', right: '1rem' };
const TOAST_MOBILE_OFFSET = { bottom: '5.5rem' };

const fontVars = `${saira.variable} ${plexSans.variable} ${plexMono.variable}`;

export default function RootLayout({ children }: { children: ReactNode }): ReactElement {
  return (
    // The next/font variables live on <html> so the --font-* tokens in globals.css resolve at :root.
    // next-themes and the density script write here before paint, hence the hydration opt-out.
    <html lang="es" className={fontVars} data-window-activity="active" suppressHydrationWarning>
      <head>
        {/* Plain inline script: next/script queues even beforeInteractive behind the runtime. */}
        <script id="density-boot" dangerouslySetInnerHTML={{ __html: DENSITY_BOOT_SCRIPT }} />
      </head>
      <body className="bg-background text-foreground antialiased">
        <StudioThemeProvider>
          <ServiceWorkerCleanup />
          <WindowActivityPolicy />
          <DesktopPerformance />
          <DesktopErrors />
          <WebMCPNavigation />
          {currentEdition() === 'web' ? <DemoBanner /> : null}
          {children}
          <Toaster position="bottom-right" offset={TOAST_OFFSET} mobileOffset={TOAST_MOBILE_OFFSET} />
        </StudioThemeProvider>
      </body>
    </html>
  );
}
