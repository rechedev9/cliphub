import { mapCoverUrl } from '@/lib/api/game-assets';
import type { ReactNode } from 'react';
import type { Preset } from '@/lib/api/types';
import { cn } from '@/lib/utils';

const PRESET_HUD: Record<string, string> = {
  'viral-60-clean': 'deathnotices', 'viral-aggressive-60': 'deathnotices',
  parallax: 'deathnotices', 'parallax-soft': 'deathnotices', 'parallax-max': 'deathnotices',
  'redline-cinema': 'deathnotices', redline: 'deathnotices', 'phonk-edit': 'deathnotices', 'clean-pov-60': 'clean', 'full-hud-60': 'gameplay',
};

/** The HUD a style records: CS2's full HUD, only its kill feed, or none. */
export function presetHudMode(preset: Preset): string | undefined {
  return preset.hudMode ?? PRESET_HUD[preset.name];
}

export function presetHasLettering(preset: Preset): boolean {
  return preset.name.startsWith('parallax') || preset.name.startsWith('redline') || preset.name === 'phonk-edit';
}

/** The style's example scene on a 90x160 board; `feed` false leaves the kill feed to the caller. */
export function PresetScene({ preset, feed = true, map = 'de_ancient', centered = false }: { preset: Preset; feed?: boolean; map?: string; centered?: boolean }): ReactNode {
  const aggressive = preset.name === 'viral-aggressive-60';
  const hud = presetHudMode(preset);
  return (
    <>
      <rect width="90" height="160" fill={aggressive ? '#4b2768' : '#33465b'} />
      <path d="M0 78L43 61L90 78V160H0Z" fill={aggressive ? '#6e497d' : '#657386'} />
      <path d="M0 23L30 45V113L0 146Z" fill={aggressive ? '#c174a1' : '#98a5ad'} />
      <path d="M90 33L66 48V112L90 143Z" fill={aggressive ? '#8f5289' : '#768591'} />
      <path d="M35 73H58V105H35Z" fill="#182433" />
      <path d="M46 160L55 117L67 109L77 127L79 160Z" fill="#142331" />
      <image href={mapCoverUrl(map) ?? mapCoverUrl('de_ancient')} width="90" height="160" preserveAspectRatio="xMidYMid slice"
        style={{ filter: aggressive ? 'contrast(1.12) saturate(1.65)' : 'none' }} />
      <path d="M41 82H49M45 78V86" stroke="#a5ee80" strokeWidth="1" />
      {hud === 'gameplay' ? <>
        <rect x="4" y="5" width="21" height="21" rx="2" fill="#101c2c" />
        <path d="M9 21V10H19V17H14V24" fill="none" stroke="#aac4d8" strokeWidth="2" />
        <rect x="5" y="149" width="22" height="4" fill="#cfe8f2" />
        <rect x="66" y="149" width="19" height="4" fill="#cfe8f2" />
      </> : null}
      {/* The game's kill feed, two lines large enough to tell Kill Feed from Clean POV at thumbnail size. */}
      {centered ? (
        <g transform="translate(22 28)">
          <rect width="46" height="7" rx="1" fill="black" opacity=".85" />
          <text x="23" y="5" textAnchor="middle" fill="white" fontSize="4">Jugador · Rival</text>
        </g>
      ) : null}
      {feed && (hud === 'gameplay' || hud === 'deathnotices') ? [8, 18].map((y) => (
        <g key={y}>
          <rect x="40" y={y} width="46" height="8" rx="1.5" fill="#0d1722" stroke="#e5484d" strokeWidth=".8" />
          <rect x="43" y={y + 3} width="13" height="2" fill="#22d9ee" />
          <path d={`M59 ${y + 2.5}H67L68 ${y + 4}H59Z`} fill="#e8eef2" />
          <rect x="71" y={y + 3} width="12" height="2" fill="#f4b873" />
        </g>
      )) : null}
      {preset.name.startsWith('parallax') ? (
        <g>
          <rect width="90" height="160" fill="#391c0c" opacity=".34" />
          <g transform="skewY(-6)" fontSize="21" fontWeight="950" textAnchor="middle">
            <text x="48" y="71" textLength="76" lengthAdjust="spacingAndGlyphs" fill="#561e14">FOCUS</text>
            <text x="44" y="68" textLength="76" lengthAdjust="spacingAndGlyphs" fill="#ff6741">FOCUS</text>
          </g>
          <path d="M75 0H90V160H69Z" fill="#272527" opacity=".85" style={{ filter: 'blur(2px)' }} />
        </g>
      ) : null}
      {preset.name === 'redline-cinema' ? (
        <g>
          <rect width="90" height="160" fill="#141317" opacity=".66" />
          <path d="M0 0H90V39H0ZM0 118H90V160H0Z" fill="#0c0d0e" />
          <path d="M0 77H90" stroke="#fb3927" strokeWidth="1.5" />
          <text x="45" y="84" textLength="82" lengthAdjust="spacingAndGlyphs" fontWeight="950" textAnchor="middle" fill="#f3e5c7" fontSize="27">CINEMA</text>
          <path d="M32 91H58" stroke="#fc3320" strokeWidth="2" />
        </g>
      ) : null}
      {preset.name === 'redline' ? (
        <g>
          <rect width="90" height="160" fill="#ed2816" opacity=".62" />
          <path d="M0 50L90 32V62L0 77Z M0 81L90 67V68L0 83Z M0 115L68 93L0 121Z M90 85L62 89L90 81Z" fill="#140f15" />
          <text x="45" y="61" fill="#fff5db" transform="rotate(-10 45 56)" fontWeight="950" fontStyle="italic" textAnchor="middle" fontSize="16">REDLINE</text>
          <path d="M0 131L90 113V116L0 135Z M5 139L85 122L0 147Z" fill="#ffefdc" />
        </g>
      ) : null}
      {preset.name === 'phonk-edit' ? (
        <g>
          <rect width="90" height="160" fill="#151126" opacity=".46" />
          <path d="M0 26L26 57M90 26L64 57M0 134L26 103M90 134L64 103" stroke="#62f4fe" strokeWidth="3" opacity=".45" />
          <g fontSize="18" fontStyle="italic" fontWeight="900" textAnchor="middle">
            <text x="43" y="86" fill="#ff2661">PHONK</text>
            <text x="47" y="86" fill="#00ddee">PHONK</text>
            <text x="45" y="85" fill="#efff57">PHONK</text>
          </g>
        </g>
      ) : null}
      {aggressive ? <path d="M0 88H90M0 91H90" stroke="#ff2d78" opacity=".35" /> : null}
    </>
  );
}

/** An explicitly illustrative comparison of the registry's HUD and colour choices. */
export function PresetPreview({ preset, className, map, centered }: { preset: Preset; map?: string; centered?: boolean; className?: string }): ReactNode {
  return (
    <div aria-hidden className={cn('relative aspect-[9/16] shrink-0 overflow-hidden rounded border border-border-strong bg-surface-0', className)}>
      <svg viewBox="0 0 90 160" className="size-full" preserveAspectRatio="xMidYMid slice">
        <PresetScene preset={preset} map={map} centered={centered} />
      </svg>
    </div>
  );
}
