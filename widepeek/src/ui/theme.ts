export const WIDEPEEK_THEME = {
  surfacePrimary: '#141518',
  surfaceElevated: '#1C1D22',
  surfaceHover: '#25262C',
  borderSubtle: 'rgba(255, 255, 255, 0.09)',
  borderStrong: 'rgba(255, 255, 255, 0.16)',
  textPrimary: '#FAFAFA',
  textSecondary: '#C4C4CC',
  textMuted: '#94949E',
  accent: '#FF5500',
  accentHover: '#FF6A1F',
  accentSoft: 'rgba(255, 85, 0, 0.14)',
  accentBorder: 'rgba(255, 85, 0, 0.38)',
  positive: '#4ADE80',
  positiveSoft: 'rgba(74, 222, 128, 0.14)',
  negative: '#F87171',
  negativeSoft: 'rgba(248, 113, 113, 0.14)',
  warning: '#FBBF24',
  warningSoft: 'rgba(251, 191, 36, 0.14)',
  faceitOrange: '#FF5500',
  stackColors: ['#D4D4D8', '#A1A1AA', '#F59E0B', '#94A3B8', '#E4E4E7'],
  fontFamily: 'Inter, "Segoe UI", -apple-system, BlinkMacSystemFont, Roboto, system-ui, sans-serif',
  numericFamily: 'Inter, "Segoe UI", -apple-system, BlinkMacSystemFont, Roboto, system-ui, sans-serif',
  monoFamily: 'ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace',
} as const;

export const WIDEPEEK_SHADOW_BASE_CSS = `
:host {
  all: initial;
  font-family: ${WIDEPEEK_THEME.fontFamily};
  color: ${WIDEPEEK_THEME.textPrimary};
  box-sizing: border-box;
  line-height: 1.35;
}
*, *::before, *::after {
  box-sizing: border-box;
}
button, input, select {
  font-family: inherit;
}
`;
