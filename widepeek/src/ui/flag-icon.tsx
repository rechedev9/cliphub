import React from 'react';
import { WIDEPEEK_THEME } from './theme.ts';

type FlagBands =
  | { dir: 'h'; colors: [string, string, string] }
  | { dir: 'v'; colors: [string, string, string] }
  | { dir: 'h2'; colors: [string, string]; triangle?: string; canton?: string }
  | { dir: 'cross'; bg: string; fg: string };

const FLAG_BANDS: Record<string, FlagBands> = {
  ES: { dir: 'h', colors: ['#AA151B', '#F1BF00', '#AA151B'] },
  FR: { dir: 'v', colors: ['#0055A4', '#FFFFFF', '#EF4135'] },
  DE: { dir: 'h', colors: ['#111111', '#DD0000', '#FFCE00'] },
  RU: { dir: 'h', colors: ['#FFFFFF', '#0039A6', '#D52B1E'] },
  UA: { dir: 'h2', colors: ['#005BBB', '#FFD500'] },
  PL: { dir: 'h2', colors: ['#FFFFFF', '#DC143C'] },
  NL: { dir: 'h', colors: ['#AE1C28', '#FFFFFF', '#21468B'] },
  BE: { dir: 'v', colors: ['#111111', '#FAE042', '#ED2939'] },
  IT: { dir: 'v', colors: ['#009246', '#FFFFFF', '#CE2B37'] },
  RO: { dir: 'v', colors: ['#002B7F', '#FCD116', '#CE1126'] },
  RS: { dir: 'h', colors: ['#C6363C', '#0C4076', '#FFFFFF'] },
  HU: { dir: 'h', colors: ['#CE2939', '#FFFFFF', '#477050'] },
  BG: { dir: 'h', colors: ['#FFFFFF', '#00966E', '#D62612'] },
  SE: { dir: 'h', colors: ['#006AA7', '#FECC00', '#006AA7'] },
  FI: { dir: 'h', colors: ['#FFFFFF', '#003580', '#FFFFFF'] },
  DK: { dir: 'h', colors: ['#C60C30', '#FFFFFF', '#C60C30'] },
  NO: { dir: 'h', colors: ['#BA0C2F', '#00205B', '#BA0C2F'] },
  PT: { dir: 'v', colors: ['#006600', '#FF0000', '#FF0000'] },
  BR: { dir: 'h', colors: ['#009C3B', '#FFDF00', '#009C3B'] },
  US: { dir: 'h', colors: ['#3C3B6E', '#FFFFFF', '#B22234'] },
  GB: { dir: 'h', colors: ['#012169', '#C8102E', '#012169'] },
  TR: { dir: 'h', colors: ['#E30A17', '#FFFFFF', '#E30A17'] },
  IL: { dir: 'h', colors: ['#0038B8', '#FFFFFF', '#0038B8'] },
  PS: { dir: 'h', colors: ['#111111', '#FFFFFF', '#007A3D'] },
  CZ: { dir: 'h2', colors: ['#FFFFFF', '#D7141A'], triangle: '#11457E' },
  SK: { dir: 'h', colors: ['#FFFFFF', '#0B4EA2', '#EE1C25'] },
  LT: { dir: 'h', colors: ['#FDB913', '#006A44', '#C1272D'] },
  LV: { dir: 'h', colors: ['#9E3039', '#FFFFFF', '#9E3039'] },
  EE: { dir: 'h', colors: ['#0072CE', '#111111', '#FFFFFF'] },
  KZ: { dir: 'h', colors: ['#00AFCA', '#FEC50C', '#00AFCA'] },
  AR: { dir: 'h', colors: ['#74ACDF', '#FFFFFF', '#74ACDF'] },
  CA: { dir: 'v', colors: ['#D80621', '#FFFFFF', '#D80621'] },
  AU: { dir: 'h', colors: ['#012169', '#FFFFFF', '#C8102E'] },
  MN: { dir: 'v', colors: ['#C4272F', '#015197', '#C4272F'] },
  HR: { dir: 'h', colors: ['#FF0000', '#FFFFFF', '#171796'] },
  BY: { dir: 'h2', colors: ['#C8313E', '#4AA657'] },
  AT: { dir: 'h', colors: ['#ED2939', '#FFFFFF', '#ED2939'] },
  CH: { dir: 'cross', bg: '#FF0000', fg: '#FFFFFF' },
  CL: { dir: 'h2', colors: ['#FFFFFF', '#D52B1E'], canton: '#0039A6' },
  GR: { dir: 'h', colors: ['#0D5EAF', '#FFFFFF', '#0D5EAF'] },
};

export function FlagIcon({
  code,
  size = 'sm',
}: {
  code: string;
  size?: 'xs' | 'sm';
}): React.ReactElement | null {
  const upper = code.trim().toUpperCase();
  if (!upper) {
    return null;
  }
  const spec = FLAG_BANDS[upper];
  const width = size === 'xs' ? 14 : 16;
  const height = size === 'xs' ? 10 : 11;

  if (!spec) {
    return (
      <span
        title={upper}
        style={{
          fontSize: 8.5,
          fontWeight: 700,
          padding: '0 3px',
          borderRadius: 2,
          background: 'rgba(255, 255, 255, 0.06)',
          color: WIDEPEEK_THEME.textSecondary,
          lineHeight: '12px',
          flexShrink: 0,
        }}
      >
        {upper}
      </span>
    );
  }

  return (
    <svg
      width={width}
      height={height}
      viewBox="0 0 18 12"
      aria-label={upper}
      style={{ borderRadius: 2, flexShrink: 0, boxShadow: '0 0 0 1px rgba(255,255,255,0.14)' }}
    >
      <title>{upper}</title>
      {spec.dir === 'h' && (
        <>
          <rect x="0" y="0" width="18" height="4" fill={spec.colors[0]} />
          <rect x="0" y="4" width="18" height="4" fill={spec.colors[1]} />
          <rect x="0" y="8" width="18" height="4" fill={spec.colors[2]} />
        </>
      )}
      {spec.dir === 'v' && (
        <>
          <rect x="0" y="0" width="6" height="12" fill={spec.colors[0]} />
          <rect x="6" y="0" width="6" height="12" fill={spec.colors[1]} />
          <rect x="12" y="0" width="6" height="12" fill={spec.colors[2]} />
        </>
      )}
      {spec.dir === 'h2' && (
        <>
          <rect x="0" y="0" width="18" height="6" fill={spec.colors[0]} />
          <rect x="0" y="6" width="18" height="6" fill={spec.colors[1]} />
          {spec.canton && <rect x="0" y="0" width="6" height="6" fill={spec.canton} />}
          {spec.triangle && <polygon points="0,0 9,6 0,12" fill={spec.triangle} />}
        </>
      )}
      {spec.dir === 'cross' && (
        <>
          <rect x="0" y="0" width="18" height="12" fill={spec.bg} />
          <rect x="7.5" y="2" width="3" height="8" fill={spec.fg} />
          <rect x="5" y="4.5" width="8" height="3" fill={spec.fg} />
        </>
      )}
    </svg>
  );
}
