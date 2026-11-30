import React, { useState } from 'react';
import { CS2_MAP_LABELS } from '../../faceit/endpoints.ts';
import type {
  FaceitMatchDetails,
  TeamEloSummary,
  TeamMapVetoStat,
  TeamRecentStatsSummary,
} from '../../faceit/types.ts';
import { WIDEPEEK_THEME } from '../../ui/theme.ts';

export interface TeamEloBannerProps {
  match: FaceitMatchDetails;
  eloSummary: TeamEloSummary | null;
  faction1Stats: TeamRecentStatsSummary | null;
  faction2Stats: TeamRecentStatsSummary | null;
  vetoStats: TeamMapVetoStat[];
  showTeamElo: boolean;
  showTeamStats: boolean;
  showMapVeto: boolean;
  defaultVetoExpanded: boolean;
  maxWidth?: number;
}

function formatMapLabel(raw: string): string {
  const lower = raw.toLowerCase();
  if (CS2_MAP_LABELS[lower]) {
    return CS2_MAP_LABELS[lower];
  }
  const stripped = lower.replace(/^de_/, '');
  return stripped.length > 0 ? stripped[0].toUpperCase() + stripped.slice(1) : raw;
}

function formatWinRate(wr: number | null): string {
  return wr === null ? '—' : `${Math.round(wr)}%`;
}

function wrColor(wr: number | null): string {
  if (wr === null) {
    return WIDEPEEK_THEME.textMuted;
  }
  if (wr >= 58) {
    return WIDEPEEK_THEME.positive;
  }
  if (wr <= 42) {
    return WIDEPEEK_THEME.negative;
  }
  return WIDEPEEK_THEME.textPrimary;
}

const BANNER_CSS = `
.wp-veto-toggle {
  border: 1px solid rgba(255, 255, 255, 0.09);
  background: rgba(255, 255, 255, 0.03);
  color: ${WIDEPEEK_THEME.textSecondary};
  font-size: 10px;
  font-weight: 600;
  padding: 2px 9px;
  border-radius: 4px;
  cursor: pointer;
  white-space: nowrap;
  transition: background-color 120ms ease, color 120ms ease, border-color 120ms ease;
}
.wp-veto-toggle:hover {
  background: rgba(255, 255, 255, 0.07);
  color: ${WIDEPEEK_THEME.textPrimary};
  border-color: rgba(255, 255, 255, 0.18);
}
.wp-veto-toggle:focus-visible {
  outline: 2px solid ${WIDEPEEK_THEME.accent};
  outline-offset: 2px;
}
`;

function TeamAvgStatsRow({
  stats,
  align,
}: {
  stats: TeamRecentStatsSummary;
  align: 'left' | 'right';
}): React.ReactElement {
  return (
    <div
      style={{
        display: 'flex',
        alignItems: 'center',
        justifyContent: align === 'left' ? 'flex-start' : 'flex-end',
        gap: 14,
        fontSize: 10.5,
        fontFamily: WIDEPEEK_THEME.monoFamily,
        fontVariantNumeric: 'tabular-nums',
        color: WIDEPEEK_THEME.textSecondary,
        flexWrap: 'wrap',
      }}
    >
      <span>
        <strong style={{ color: WIDEPEEK_THEME.textPrimary, fontWeight: 600 }}>
          {stats.avgWinRate.toFixed(0)}%
        </strong>{' '}
        <span style={{ color: WIDEPEEK_THEME.textMuted, fontFamily: WIDEPEEK_THEME.fontFamily }}>Wins</span>
      </span>
      <span>
        <strong style={{ color: WIDEPEEK_THEME.textPrimary, fontWeight: 600 }}>
          {stats.avgKd.toFixed(2)}
        </strong>{' '}
        <span style={{ color: WIDEPEEK_THEME.textMuted, fontFamily: WIDEPEEK_THEME.fontFamily }}>K/D</span>
      </span>
      <span>
        <strong style={{ color: WIDEPEEK_THEME.textPrimary, fontWeight: 600 }}>
          {stats.avgKr.toFixed(2)}
        </strong>{' '}
        <span style={{ color: WIDEPEEK_THEME.textMuted, fontFamily: WIDEPEEK_THEME.fontFamily }}>K/R</span>
      </span>
      <span>
        <strong style={{ color: WIDEPEEK_THEME.textPrimary, fontWeight: 600 }}>
          {stats.avgAdr > 0 ? stats.avgAdr.toFixed(1) : '—'}
        </strong>{' '}
        <span style={{ color: WIDEPEEK_THEME.textMuted, fontFamily: WIDEPEEK_THEME.fontFamily }}>ADR</span>
      </span>
    </div>
  );
}

export function TeamEloBanner({
  match,
  eloSummary,
  faction1Stats,
  faction2Stats,
  vetoStats,
  showTeamElo,
  showTeamStats,
  showMapVeto,
  defaultVetoExpanded,
  maxWidth = 1248,
}: TeamEloBannerProps): React.ReactElement | null {
  const [vetoOpen, setVetoOpen] = useState(defaultVetoExpanded);
  const hasVeto = showMapVeto && vetoStats.length > 0;
  const hasElo = showTeamElo && eloSummary !== null;
  const hasStats = showTeamStats && faction1Stats !== null && faction2Stats !== null;

  if (!hasElo && !hasStats && !hasVeto) {
    return null;
  }

  const pickedMap = match.voting?.map?.pick?.[0];
  const mapLabel = pickedMap ? formatMapLabel(pickedMap) : null;
  const f1Pct = eloSummary ? Math.round(eloSummary.faction1WinProb * 100) : 50;
  const f2Pct = 100 - f1Pct;

  return (
    <div
      style={{
        background: '#161618',
        border: '1px solid rgba(255, 255, 255, 0.07)',
        borderRadius: 8,
        margin: '0 auto 14px',
        width: '100%',
        maxWidth,
        overflow: 'hidden',
      }}
    >
      <style>{BANNER_CSS}</style>

      {(hasElo || hasStats) && (
        <div
          style={{
            padding: '10px 16px',
            display: 'grid',
            gridTemplateColumns: 'minmax(0, 1fr) minmax(200px, 250px) minmax(0, 1fr)',
            alignItems: 'center',
            gap: 20,
          }}
        >
          <div style={{ display: 'flex', flexDirection: 'column', gap: 5, minWidth: 0 }}>
            {hasElo && eloSummary && (
              <div
                style={{
                  display: 'flex',
                  alignItems: 'baseline',
                  justifyContent: 'space-between',
                  gap: 10,
                  flexWrap: 'wrap',
                }}
              >
                <div style={{ display: 'flex', alignItems: 'baseline', gap: 8, minWidth: 0 }}>
                  <span
                    style={{
                      fontSize: 13,
                      fontWeight: 700,
                      color: WIDEPEEK_THEME.textPrimary,
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                      whiteSpace: 'nowrap',
                    }}
                  >
                    {match.teams.faction1.name}
                  </span>
                  <span
                    style={{
                      fontSize: 12.5,
                      fontWeight: 600,
                      fontFamily: WIDEPEEK_THEME.monoFamily,
                      fontVariantNumeric: 'tabular-nums',
                      color: WIDEPEEK_THEME.textPrimary,
                      whiteSpace: 'nowrap',
                    }}
                  >
                    {eloSummary.faction1Avg.toLocaleString()}{' '}
                    <span style={{ fontSize: 10.5, fontWeight: 500, color: WIDEPEEK_THEME.textMuted }}>avg</span>
                  </span>
                  {faction1Stats && faction1Stats.totalMatches > 0 ? (
                    <span
                      style={{
                        fontSize: 11,
                        color: WIDEPEEK_THEME.textMuted,
                        fontVariantNumeric: 'tabular-nums',
                        whiteSpace: 'nowrap',
                      }}
                    >
                      {faction1Stats.totalMatches.toLocaleString()} matches
                    </span>
                  ) : (
                    <span
                      style={{
                        fontSize: 11,
                        color: WIDEPEEK_THEME.textMuted,
                        fontVariantNumeric: 'tabular-nums',
                        whiteSpace: 'nowrap',
                      }}
                    >
                      {eloSummary.faction1Total.toLocaleString()}
                    </span>
                  )}
                </div>

                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: 4,
                    fontSize: 11,
                    fontFamily: WIDEPEEK_THEME.monoFamily,
                    fontVariantNumeric: 'tabular-nums',
                    whiteSpace: 'nowrap',
                  }}
                >
                  <span style={{ color: WIDEPEEK_THEME.positive, fontWeight: 600 }}>
                    +{eloSummary.faction1WinGain}
                  </span>
                  <span style={{ color: '#3F3F46' }}>/</span>
                  <span style={{ color: WIDEPEEK_THEME.negative, fontWeight: 600 }}>
                    -{eloSummary.faction1LossDrop}
                  </span>
                </div>
              </div>
            )}
            {hasStats && faction1Stats && <TeamAvgStatsRow stats={faction1Stats} align="left" />}
          </div>

          <div
            style={{
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              justifyContent: 'center',
              gap: 6,
            }}
          >
            {hasElo && (
              <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 4, width: '100%' }}>
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    width: '100%',
                    gap: 6,
                    fontSize: 10.5,
                    fontFamily: WIDEPEEK_THEME.monoFamily,
                    fontVariantNumeric: 'tabular-nums',
                  }}
                >
                  <span style={{ color: WIDEPEEK_THEME.textPrimary, fontWeight: 600, flexShrink: 0 }}>{f1Pct}%</span>
                  <span
                    style={{
                      color: WIDEPEEK_THEME.textSecondary,
                      fontFamily: WIDEPEEK_THEME.fontFamily,
                      fontSize: 10.5,
                      fontWeight: 600,
                      minWidth: 0,
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                      whiteSpace: 'nowrap',
                    }}
                  >
                    {mapLabel ?? match.status}
                  </span>
                  <span style={{ color: WIDEPEEK_THEME.textPrimary, fontWeight: 600, flexShrink: 0 }}>{f2Pct}%</span>
                </div>
                <div
                  style={{
                    height: 3.5,
                    width: '100%',
                    borderRadius: 999,
                    background: '#27272A',
                    overflow: 'hidden',
                    display: 'flex',
                  }}
                >
                  <div style={{ width: `${f1Pct}%`, background: '#E4E4E7' }} />
                  <div style={{ width: `${f2Pct}%`, background: WIDEPEEK_THEME.accent }} />
                </div>
              </div>
            )}

            {hasVeto && (
              <button
                type="button"
                className="wp-veto-toggle"
                onClick={() => setVetoOpen((prev) => !prev)}
                aria-expanded={vetoOpen}
              >
                {vetoOpen ? 'Hide Veto ▴' : `Map Veto (${vetoStats.length}) ▾`}
              </button>
            )}
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: 5, minWidth: 0 }}>
            {hasElo && eloSummary && (
              <div
                style={{
                  display: 'flex',
                  alignItems: 'baseline',
                  justifyContent: 'space-between',
                  gap: 10,
                  flexWrap: 'wrap-reverse',
                }}
              >
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: 4,
                    fontSize: 11,
                    fontFamily: WIDEPEEK_THEME.monoFamily,
                    fontVariantNumeric: 'tabular-nums',
                    whiteSpace: 'nowrap',
                  }}
                >
                  <span style={{ color: WIDEPEEK_THEME.positive, fontWeight: 600 }}>
                    +{eloSummary.faction2WinGain}
                  </span>
                  <span style={{ color: '#3F3F46' }}>/</span>
                  <span style={{ color: WIDEPEEK_THEME.negative, fontWeight: 600 }}>
                    -{eloSummary.faction2LossDrop}
                  </span>
                </div>

                <div
                  style={{
                    display: 'flex',
                    alignItems: 'baseline',
                    justifyContent: 'flex-end',
                    gap: 8,
                    minWidth: 0,
                    maxWidth: '100%',
                    marginLeft: 'auto',
                  }}
                >
                  {faction2Stats && faction2Stats.totalMatches > 0 ? (
                    <span
                      style={{
                        fontSize: 11,
                        color: WIDEPEEK_THEME.textMuted,
                        fontVariantNumeric: 'tabular-nums',
                        whiteSpace: 'nowrap',
                      }}
                    >
                      {faction2Stats.totalMatches.toLocaleString()} matches
                    </span>
                  ) : (
                    <span
                      style={{
                        fontSize: 11,
                        color: WIDEPEEK_THEME.textMuted,
                        fontVariantNumeric: 'tabular-nums',
                        whiteSpace: 'nowrap',
                      }}
                    >
                      {eloSummary.faction2Total.toLocaleString()}
                    </span>
                  )}
                  <span
                    style={{
                      fontSize: 12.5,
                      fontWeight: 600,
                      fontFamily: WIDEPEEK_THEME.monoFamily,
                      fontVariantNumeric: 'tabular-nums',
                      color: WIDEPEEK_THEME.textPrimary,
                      whiteSpace: 'nowrap',
                    }}
                  >
                    {eloSummary.faction2Avg.toLocaleString()}{' '}
                    <span style={{ fontSize: 10.5, fontWeight: 500, color: WIDEPEEK_THEME.textMuted }}>avg</span>
                  </span>
                  <span
                    style={{
                      fontSize: 13,
                      fontWeight: 700,
                      color: WIDEPEEK_THEME.textPrimary,
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                      whiteSpace: 'nowrap',
                    }}
                  >
                    {match.teams.faction2.name}
                  </span>
                </div>
              </div>
            )}
            {hasStats && faction2Stats && <TeamAvgStatsRow stats={faction2Stats} align="right" />}
          </div>
        </div>
      )}

      {!hasElo && !hasStats && hasVeto && (
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            padding: '8px 16px',
            fontSize: 11,
          }}
        >
          <span style={{ fontWeight: 600, color: WIDEPEEK_THEME.textSecondary }}>
            Map Veto Stats <span style={{ color: WIDEPEEK_THEME.textMuted }}>· Last 30 matches</span>
          </span>
          <button
            type="button"
            className="wp-veto-toggle"
            onClick={() => setVetoOpen((prev) => !prev)}
            aria-expanded={vetoOpen}
          >
            {vetoOpen ? 'Hide ▴' : `Show (${vetoStats.length}) ▾`}
          </button>
        </div>
      )}

      {hasVeto && vetoOpen && (
        <div
          style={{
            borderTop: '1px solid rgba(255, 255, 255, 0.06)',
            background: 'rgba(0, 0, 0, 0.18)',
            padding: '10px 16px 12px',
          }}
        >
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 12,
              fontSize: 10.5,
              color: WIDEPEEK_THEME.textMuted,
              marginBottom: 8,
            }}
          >
            <span style={{ flexShrink: 0 }}>Combined last-30 map performance (★ most played)</span>
            <span
              style={{
                minWidth: 0,
                overflow: 'hidden',
                textOverflow: 'ellipsis',
                whiteSpace: 'nowrap',
              }}
            >
              {match.teams.faction1.name} vs {match.teams.faction2.name}
            </span>
          </div>
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(156px, 1fr))',
              gap: 6,
            }}
          >
            {vetoStats.map((row) => (
              <div
                key={row.map}
                style={{
                  background: '#161618',
                  border: '1px solid rgba(255, 255, 255, 0.07)',
                  borderRadius: 6,
                  padding: '6px 9px',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 4,
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 6 }}>
                  <span style={{ fontSize: 11.5, fontWeight: 600, color: WIDEPEEK_THEME.textPrimary }}>
                    {formatMapLabel(row.map)}
                  </span>
                  {row.smartHint === 'ban' && (
                    <span
                      style={{
                        fontSize: 9,
                        fontWeight: 700,
                        letterSpacing: '0.04em',
                        padding: '1px 5px',
                        borderRadius: 3,
                        color: WIDEPEEK_THEME.negative,
                        background: 'rgba(248, 113, 113, 0.1)',
                        border: '1px solid rgba(248, 113, 113, 0.2)',
                      }}
                    >
                      BAN
                    </span>
                  )}
                  {row.smartHint === 'pick' && (
                    <span
                      style={{
                        fontSize: 9,
                        fontWeight: 700,
                        letterSpacing: '0.04em',
                        padding: '1px 5px',
                        borderRadius: 3,
                        color: WIDEPEEK_THEME.positive,
                        background: 'rgba(74, 222, 128, 0.1)',
                        border: '1px solid rgba(74, 222, 128, 0.2)',
                      }}
                    >
                      PICK
                    </span>
                  )}
                </div>
                <div
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    fontSize: 10.5,
                    fontFamily: WIDEPEEK_THEME.monoFamily,
                    fontVariantNumeric: 'tabular-nums',
                  }}
                >
                  <span style={{ color: wrColor(row.faction1WinRate) }}>
                    {row.f1MostPlayed ? '★ ' : ''}
                    {row.faction1Matches}g · {formatWinRate(row.faction1WinRate)}
                  </span>
                  <span style={{ color: '#3F3F46' }}>|</span>
                  <span style={{ color: wrColor(row.faction2WinRate) }}>
                    {row.f2MostPlayed ? '★ ' : ''}
                    {row.faction2Matches}g · {formatWinRate(row.faction2WinRate)}
                  </span>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
