'use client';

import type { ReactNode } from 'react';
import { ThemeProvider } from 'next-themes';

export function StudioThemeProvider({
  children,
  forcedTheme,
}: {
  children: ReactNode;
  forcedTheme?: string;
}): ReactNode {
  return (
    <ThemeProvider
      attribute="class"
      defaultTheme="dark"
      forcedTheme={forcedTheme}
      enableSystem={forcedTheme === undefined}
      disableTransitionOnChange
    >
      {children}
    </ThemeProvider>
  );
}
