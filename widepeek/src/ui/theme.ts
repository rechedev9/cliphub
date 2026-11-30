export const WIDEPEEK_THEME = {
  surfacePrimary: '#141416',
  surfaceElevated: '#1A1B1F',
  surfaceHover: '#222328',
  borderSubtle: 'rgba(255, 255, 255, 0.07)',
  borderStrong: 'rgba(255, 255, 255, 0.14)',
  textPrimary: '#F4F4F5',
  textSecondary: '#A1A1AA',
  textMuted: '#71717A',
  accent: '#FF5500',
  accentHover: '#FF6A1F',
  accentSoft: 'rgba(255, 85, 0, 0.12)',
  accentBorder: 'rgba(255, 85, 0, 0.34)',
  positive: '#4ADE80',
  positiveSoft: 'rgba(74, 222, 128, 0.12)',
  negative: '#F87171',
  negativeSoft: 'rgba(248, 113, 113, 0.12)',
  warning: '#FBBF24',
  warningSoft: 'rgba(251, 191, 36, 0.12)',
  faceitOrange: '#FF5500',
  stackColors: ['#D4D4D8', '#A1A1AA', '#F59E0B', '#94A3B8', '#E4E4E7'],
  fontFamily: 'Inter, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif',
  monoFamily: 'ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace',
} as const;

export const WIDEPEEK_SHADOW_BASE_CSS = `
:host {
  all: initial;
  font-family: ${WIDEPEEK_THEME.fontFamily};
  color: ${WIDEPEEK_THEME.textPrimary};
  box-sizing: border-box;
  -webkit-font-smoothing: antialiased;
}
*, *::before, *::after {
  box-sizing: border-box;
}
button, input, select {
  font-family: inherit;
}
`;
