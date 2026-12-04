import React, { useEffect, useRef, useState } from 'react';
import { CS2_MAP_LABELS } from '../../faceit/endpoints.ts';
import type {
  EncounterSummary,
  FaceitMatchPlayer,
  PlayerRecentSummary,
  StackGroup,
} from '../../faceit/types.ts';
import { buildSteamProfileUrl } from '../../lib/links.ts';
import { FlagIcon } from '../../ui/flag-icon.tsx';
import { WIDEPEEK_THEME } from '../../ui/theme.ts';

export interface PlayerBadgeStripProps {
  player: FaceitMatchPlayer;
  summary: PlayerRecentSummary | null;
  pickedMap: string | null;
  stack: StackGroup | null;
  encounter: EncounterSummary | null;
  showStats: boolean;
  showCountryFlags: boolean;
  showTotalMatches: boolean;
  showSmurfBadge: boolean;
  showStacks: boolean;
  showEncounters: boolean;
  showSteamLink: boolean;
  embedded?: boolean;
}

const STRIP_CSS = `
.wp-steam-link {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 22px;
  height: 22px;
  border-radius: 5px;
  color: ${WIDEPEEK_THEME.textSecondary};
  text-decoration: none;
  background: transparent;
  border: 1px solid transparent;
  transition: color 120ms ease, background-color 120ms ease, border-color 120ms ease;
}
.wp-steam-link:hover {
  color: ${WIDEPEEK_THEME.textPrimary};
  background: rgba(255, 255, 255, 0.08);
  border-color: rgba(255, 255, 255, 0.14);
}
.wp-enc-btn {
  border: 1px solid rgba(255, 255, 255, 0.14);
  background: rgba(255, 255, 255, 0.05);
  color: ${WIDEPEEK_THEME.textSecondary};
  font-size: 11px;
  font-weight: 600;
  line-height: 1.2;
  padding: 2px 7px;
  border-radius: 4px;
  cursor: pointer;
  white-space: nowrap;
  transition: border-color 120ms ease, background-color 120ms ease, color 120ms ease;
}
.wp-enc-btn:hover, .wp-enc-btn-open {
  border-color: ${WIDEPEEK_THEME.accentBorder};
  background: ${WIDEPEEK_THEME.accentSoft};
  color: ${WIDEPEEK_THEME.textPrimary};
}
.wp-steam-link:focus-visible, .wp-enc-btn:focus-visible {
  outline: 2px solid ${WIDEPEEK_THEME.accent};
  outline-offset: 2px;
}
`;

function formatMapLabel(raw: string): string {
  const lower = raw.toLowerCase();
  if (CS2_MAP_LABELS[lower]) {
    return CS2_MAP_LABELS[lower];
  }
  const stripped = lower.replace(/^de_/, '');
  return stripped.length > 0 ? stripped[0].toUpperCase() + stripped.slice(1) : raw;
}

function formatRelativeDate(ts: number): string {
  if (!ts) {
    return '';
  }
  const diffDays = Math.max(0, Math.floor((Date.now() - ts) / 86_400_000));
  if (diffDays === 0) return 'Today';
  if (diffDays === 1) return '1d ago';
  if (diffDays < 30) return `${diffDays}d ago`;
  return `${Math.floor(diffDays / 30)}mo ago`;
}

function metricValueColor(kind: 'kd' | 'kr' | 'adr' | 'hs' | 'wr', value: number): string {
  if (kind === 'kd') {
    if (value >= 1.2) return WIDEPEEK_THEME.positive;
    if (value <= 0.85) return WIDEPEEK_THEME.negative;
  } else if (kind === 'kr') {
    if (value >= 0.8) return WIDEPEEK_THEME.positive;
    if (value <= 0.6) return WIDEPEEK_THEME.negative;
  } else if (kind === 'adr') {
    if (value >= 86) return WIDEPEEK_THEME.positive;
    if (value > 0 && value <= 66) return WIDEPEEK_THEME.negative;
  } else if (kind === 'wr') {
    if (value >= 58) return WIDEPEEK_THEME.positive;
    if (value <= 42) return WIDEPEEK_THEME.negative;
  }
  return WIDEPEEK_THEME.textPrimary;
}

function SteamIcon(): React.ReactElement {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <path d="M11.979 0C5.678 0 .511 4.86.022 11.037l6.432 2.658a3.387 3.387 0 0 1 1.912-.59c.064 0 .127.003.19.008l2.861-4.142V8.91a4.528 4.528 0 0 1 4.524-4.524c2.494 0 4.524 2.031 4.524 4.527s-2.03 4.525-4.524 4.525h-.105l-4.076 2.911c0 .052.004.105.004.159 0 1.875-1.515 3.396-3.39 3.396-1.635 0-3.016-1.173-3.331-2.727L.436 15.27C1.862 20.307 6.486 24 11.979 24c6.627 0 11.999-5.373 11.999-12S18.605 0 11.979 0zM7.54 18.21l-1.473-.61c.262.543.714.999 1.314 1.25 1.297.539 2.793-.076 3.332-1.375.263-.63.264-1.319.005-1.949s-.75-1.121-1.377-1.383c-.624-.26-1.29-.249-1.878-.03l1.523.63c.956.4 1.409 1.5 1.009 2.455-.397.957-1.497 1.41-2.454 1.012H7.54zm11.415-9.303a3.015 3.015 0 0 0-3.015-3.015 3.015 3.015 0 0 0-3.015 3.015 3.015 3.015 0 0 0 3.015 3.015 3.015 3.015 0 0 0 3.015-3.015zm-5.273-.005a2.262 2.262 0 1 1 4.524 0 2.262 2.262 0 0 1-4.524 0z" />
    </svg>
  );
}

export function PlayerBadgeStrip({
  player,
  summary,
  pickedMap,
  stack,
  encounter,
  showStats,
  showCountryFlags,
  showTotalMatches,
  showSmurfBadge,
  showStacks,
  showEncounters,
  showSteamLink,
  embedded = false,
}: PlayerBadgeStripProps): React.ReactElement | null {
  const [hoverEncounters, setHoverEncounters] = useState(false);
  const [pinnedEncounters, setPinnedEncounters] = useState(false);
  const [alignRight, setAlignRight] = useState(false);
  const encounterWrapRef = useRef<HTMLDivElement | null>(null);
  const showEncounterPopover = hoverEncounters || pinnedEncounters;

  const updatePopoverAlignment = () => {
    const rect = encounterWrapRef.current?.getBoundingClientRect();
    if (!rect) {
      return;
    }
    setAlignRight(rect.left + 276 > window.innerWidth);
  };

  useEffect(() => {
    if (!pinnedEncounters) {
      return;
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setPinnedEncounters(false);
        setHoverEncounters(false);
      }
    };
    const onPointerDown = (event: PointerEvent) => {
      const wrap = encounterWrapRef.current;
      if (!wrap) {
        return;
      }
      if (!event.composedPath().includes(wrap)) {
        setPinnedEncounters(false);
        setHoverEncounters(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    document.addEventListener('pointerdown', onPointerDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      document.removeEventListener('pointerdown', onPointerDown);
    };
  }, [pinnedEncounters]);

  const steamUrl = showSteamLink ? buildSteamProfileUrl(player.gameId) : null;
  const hasFlag = showCountryFlags && Boolean(player.country);
  const hasTotalMatches = showTotalMatches && summary?.totalMatches !== null && summary?.totalMatches !== undefined;
  const hasSmurfFlag = showSmurfBadge && Boolean(summary?.isLowMatchesSmurf);
  const hasStack = showStacks && Boolean(stack);
  const mapKey = pickedMap ? pickedMap.toLowerCase() : null;
  const activeMapStat = mapKey && summary ? summary.mapStats[mapKey] : null;
  const hasStats = showStats && Boolean(summary && summary.matchesCount > 0);
  const hasStreak = Boolean(hasStats && summary?.streakType && summary.streakCount >= 2);
  const hasEncounters = Boolean(showEncounters && encounter && encounter.total > 0);
  const hasMetaRow =
    hasFlag ||
    hasSmurfFlag ||
    hasStack ||
    hasStreak ||
    hasEncounters ||
    Boolean(activeMapStat) ||
    Boolean(steamUrl);

  if (!hasStats && !hasTotalMatches && !hasMetaRow) {
    return null;
  }

  const kdaText =
    summary && summary.matchesCount > 0
      ? `${Math.round(summary.avgKills)}/${Math.round(summary.avgDeaths)}/${Math.round(summary.avgAssists)}`
      : '—';

  const columns: Array<{ label: string; val: string; color: string; title?: string }> = [];
  if (hasTotalMatches && summary?.totalMatches !== null && summary?.totalMatches !== undefined) {
    columns.push({
      label: 'Matches',
      val: summary.totalMatches.toLocaleString(),
      color: WIDEPEEK_THEME.textSecondary,
      title: 'Total lifetime CS2 FACEIT matches',
    });
  }
  if (hasStats && summary) {
    columns.push(
      {
        label: 'Wins',
        val: `${summary.winRate.toFixed(0)}%`,
        color: metricValueColor('wr', summary.winRate),
      },
      {
        label: 'K/D/A',
        val: kdaText,
        color: WIDEPEEK_THEME.textPrimary,
      },
      {
        label: 'K/D',
        val: summary.kdRatio.toFixed(2),
        color: metricValueColor('kd', summary.kdRatio),
      },
      {
        label: 'K/R',
        val: summary.krRatio.toFixed(2),
        color: metricValueColor('kr', summary.krRatio),
      },
      {
        label: 'ADR',
        val: summary.adr > 0 ? summary.adr.toFixed(0) : '—',
        color: metricValueColor('adr', summary.adr),
      },
      {
        label: 'HS%',
        val: `${summary.hsPct.toFixed(0)}%`,
        color: metricValueColor('hs', summary.hsPct),
      },
    );
  }

  return (
    <div
      style={
        embedded
          ? {
              marginTop: 0,
              background: 'transparent',
              borderTop: '1px solid rgba(255, 255, 255, 0.08)',
              overflow: 'visible',
              position: 'relative',
            }
          : {
              marginTop: 6,
              background: 'transparent',
              borderTop: '1px solid rgba(255, 255, 255, 0.08)',
              marginLeft: -12,
              marginRight: -12,
              marginBottom: -8,
              overflow: 'visible',
              position: 'relative',
            }
      }
    >
      <style>{STRIP_CSS}</style>

      {hasMetaRow && (
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 8,
            padding: columns.length > 0 ? '6px 12px 3px' : '6px 12px',
            fontSize: 11,
            lineHeight: 1.25,
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 6, minWidth: 0, flexWrap: 'wrap' }}>
            {hasFlag && <FlagIcon code={player.country} size="xs" />}

            {hasSmurfFlag && (
              <span
                title="High recent performance on a low-match account"
                style={{
                  fontSize: 10,
                  fontWeight: 700,
                  letterSpacing: '0.02em',
                  padding: '1px 6px',
                  borderRadius: 4,
                  color: WIDEPEEK_THEME.warning,
                  background: WIDEPEEK_THEME.warningSoft,
                  border: '1px solid rgba(251, 191, 36, 0.28)',
                  whiteSpace: 'nowrap',
                }}
              >
                Fresh
              </span>
            )}

            {hasStack && stack && (
              <span
                style={{
                  fontSize: 11,
                  fontWeight: 600,
                  color: WIDEPEEK_THEME.textSecondary,
                  background: 'rgba(255, 255, 255, 0.06)',
                  border: '1px solid rgba(255, 255, 255, 0.09)',
                  padding: '1px 6px',
                  borderRadius: 4,
                  whiteSpace: 'nowrap',
                }}
              >
                {stack.size}-stack
              </span>
            )}

            {hasStreak && summary && summary.streakType && (
              <span
                style={{
                  fontSize: 11,
                  fontWeight: 700,
                  padding: '1px 6px',
                  borderRadius: 4,
                  whiteSpace: 'nowrap',
                  fontVariantNumeric: 'tabular-nums',
                  background: summary.streakType === 'W' ? WIDEPEEK_THEME.positiveSoft : WIDEPEEK_THEME.negativeSoft,
                  color: summary.streakType === 'W' ? WIDEPEEK_THEME.positive : WIDEPEEK_THEME.negative,
                }}
              >
                {summary.streakType}
                {summary.streakCount}
              </span>
            )}

            {hasEncounters && encounter && (
              <div
                ref={encounterWrapRef}
                style={{ position: 'relative', display: 'inline-flex' }}
                onMouseEnter={() => {
                  updatePopoverAlignment();
                  setHoverEncounters(true);
                }}
                onMouseLeave={() => setHoverEncounters(false)}
                onBlur={(event) => {
                  if (!event.currentTarget.contains(event.relatedTarget)) {
                    setHoverEncounters(false);
                  }
                }}
              >
                <button
                  type="button"
                  aria-expanded={showEncounterPopover}
                  onClick={() => {
                    updatePopoverAlignment();
                    setPinnedEncounters((prev) => !prev);
                  }}
                  onFocus={() => {
                    updatePopoverAlignment();
                    setHoverEncounters(true);
                  }}
                  className={showEncounterPopover ? 'wp-enc-btn wp-enc-btn-open' : 'wp-enc-btn'}
                >
                  Met {encounter.total}x
                </button>

                {showEncounterPopover && (
                  <div
                    style={{
                      position: 'absolute',
                      left: alignRight ? 'auto' : 0,
                      right: alignRight ? 0 : 'auto',
                      top: '100%',
                      paddingTop: 6,
                      zIndex: 9999,
                    }}
                  >
                    <div
                      role="dialog"
                      aria-label={`Encounters with ${player.nickname}`}
                      style={{
                        width: 268,
                        maxWidth: 'calc(100vw - 24px)',
                        background: WIDEPEEK_THEME.surfaceElevated,
                        border: `1px solid ${WIDEPEEK_THEME.borderStrong}`,
                        borderRadius: 8,
                        padding: '9px 11px',
                        boxShadow: '0 16px 40px rgba(0, 0, 0, 0.82)',
                        display: 'flex',
                        flexDirection: 'column',
                        gap: 7,
                      }}
                    >
                      <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12 }}>
                        <strong style={{ color: WIDEPEEK_THEME.textPrimary }}>
                          Encounters ({encounter.total})
                        </strong>
                        <span style={{ color: WIDEPEEK_THEME.textSecondary, fontVariantNumeric: 'tabular-nums' }}>
                          Ally {encounter.winsWith}/{encounter.asTeammate} · Vs {encounter.winsAgainst}/{encounter.asOpponent}
                        </span>
                      </div>
                      <div style={{ display: 'flex', flexDirection: 'column', gap: 4, maxHeight: 164, overflowY: 'auto' }}>
                        {encounter.matches.slice(0, 6).map((m) => (
                          <div
                            key={m.matchId}
                            style={{
                              display: 'flex',
                              alignItems: 'center',
                              justifyContent: 'space-between',
                              fontSize: 11,
                              padding: '5px 8px',
                              borderRadius: 5,
                              background: WIDEPEEK_THEME.surfacePrimary,
                            }}
                          >
                            <span
                              style={{
                                fontWeight: 700,
                                color: m.userWon ? WIDEPEEK_THEME.positive : WIDEPEEK_THEME.negative,
                                fontVariantNumeric: 'tabular-nums',
                              }}
                            >
                              {m.userWon ? 'W' : 'L'} {m.score}
                            </span>
                            <span style={{ color: WIDEPEEK_THEME.textPrimary }}>{formatMapLabel(m.map)}</span>
                            <span style={{ color: WIDEPEEK_THEME.textMuted }}>
                              {m.relation === 'teammate' ? 'Ally' : 'Enemy'} · {formatRelativeDate(m.date)}
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexShrink: 0 }}>
            {activeMapStat && (
              <span
                style={{
                  fontSize: 11,
                  color: WIDEPEEK_THEME.textSecondary,
                  whiteSpace: 'nowrap',
                  fontVariantNumeric: 'tabular-nums',
                }}
              >
                <strong style={{ color: WIDEPEEK_THEME.textPrimary, fontWeight: 600 }}>
                  {formatMapLabel(activeMapStat.map)}
                </strong>{' '}
                {activeMapStat.matches}g · {activeMapStat.winRate.toFixed(0)}%
              </span>
            )}

            {steamUrl && (
              <a
                href={steamUrl}
                target="_blank"
                rel="noopener noreferrer"
                title={`Open ${player.nickname} on Steam`}
                aria-label={`Open ${player.nickname} on Steam`}
                className="wp-steam-link"
              >
                <SteamIcon />
              </a>
            )}
          </div>
        </div>
      )}

      {columns.length > 0 && (
        <div
          title={summary ? `Last ${summary.matchesCount} 5v5 CS2 matches` : undefined}
          style={{
            display: 'grid',
            gridTemplateColumns: columns
              .map((col) => (col.label === 'K/D/A' ? 'minmax(0, 1.35fr)' : 'minmax(0, 1fr)'))
              .join(' '),
            alignItems: 'center',
            padding: hasMetaRow ? '4px 10px 8px' : '7px 10px 8px',
            gap: 4,
          }}
        >
          {columns.map((col) => (
            <div
              key={col.label}
              title={col.title}
              style={{
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                gap: 2,
                minWidth: 0,
              }}
            >
              <span
                style={{
                  fontSize: 12,
                  fontWeight: 700,
                  fontFamily: WIDEPEEK_THEME.numericFamily,
                  fontVariantNumeric: 'tabular-nums',
                  letterSpacing: '-0.01em',
                  color: col.color,
                  lineHeight: 1.25,
                  whiteSpace: 'nowrap',
                }}
              >
                {col.val}
              </span>
              <span
                style={{
                  fontSize: 10,
                  fontWeight: 600,
                  letterSpacing: '0.02em',
                  color: WIDEPEEK_THEME.textMuted,
                  lineHeight: 1.2,
                }}
              >
                {col.label}
              </span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
