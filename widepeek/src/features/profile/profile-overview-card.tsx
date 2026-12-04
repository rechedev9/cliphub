import React from 'react';
import { CS2_MAP_LABELS } from '../../faceit/endpoints.ts';
import { getLevelProgress } from '../../faceit/elo.ts';
import type { PlayerRecentSummary } from '../../faceit/types.ts';
import { WIDEPEEK_THEME } from '../../ui/theme.ts';

export interface ProfileOverviewCardProps {
  elo: number;
  region: string;
  challengerCutoff: number | null;
  lastMatchDelta: number | null;
  summary: PlayerRecentSummary | null;
  showLevelProgress: boolean;
  showExtendedStats: boolean;
}

function levelColor(level: number): string {
  if (level >= 10) return '#EF4444';
  if (level >= 8) return '#FF5500';
  if (level >= 4) return '#FACC15';
  if (level >= 2) return '#22C55E';
  return '#A1A1AA';
}

function formatMapLabel(raw: string): string {
  const lower = raw.toLowerCase();
  if (CS2_MAP_LABELS[lower]) {
    return CS2_MAP_LABELS[lower];
  }
  const stripped = lower.replace(/^de_/, '');
  return stripped.length > 0 ? stripped[0].toUpperCase() + stripped.slice(1) : raw;
}

export function ProfileOverviewCard({
  elo,
  region,
  challengerCutoff,
  lastMatchDelta,
  summary,
  showLevelProgress,
  showExtendedStats,
}: ProfileOverviewCardProps): React.ReactElement | null {
  const hasStats = showExtendedStats && Boolean(summary && summary.matchesCount > 0);
  if (!showLevelProgress && !hasStats) {
    return null;
  }

  const info = getLevelProgress(elo, challengerCutoff);
  const badgeColor = levelColor(info.level);
  const deltaPositive = (lastMatchDelta ?? 0) >= 0;

  let targetSummary = `Level 10 floor (${info.currentMinElo.toLocaleString()}+)`;
  if (info.isChallenger) {
    targetSummary = `Challenger · ${region} Top 1,000`;
  } else if (info.nextLevelElo !== null) {
    targetSummary = `${info.eloNeeded.toLocaleString()} Elo to ${info.nextTargetLabel}`;
  }

  const topMaps = summary
    ? Object.values(summary.mapStats)
        .sort((a, b) => b.matches - a.matches)
        .slice(0, 3)
    : [];

  const metrics = summary
    ? [
        { label: 'Win Rate', value: `${summary.winRate.toFixed(0)}%`, good: summary.winRate >= 56, bad: summary.winRate <= 42 },
        { label: 'K/D', value: summary.kdRatio.toFixed(2), good: summary.kdRatio >= 1.2, bad: summary.kdRatio <= 0.85 },
        { label: 'K/R', value: summary.krRatio.toFixed(2), good: summary.krRatio >= 0.8, bad: summary.krRatio <= 0.6 },
        { label: 'ADR', value: summary.adr > 0 ? summary.adr.toFixed(1) : '—', good: summary.adr >= 86, bad: summary.adr > 0 && summary.adr <= 66 },
        { label: 'HS %', value: `${summary.hsPct.toFixed(0)}%`, good: false, bad: false },
      ]
    : [];

  return (
    <div
      style={{
        background: '#16171B',
        border: `1px solid ${WIDEPEEK_THEME.borderSubtle}`,
        borderRadius: 8,
        margin: '0 0 12px',
        overflow: 'hidden',
      }}
    >
      {showLevelProgress && (
        <div
          style={{
            padding: '12px 16px',
            display: 'flex',
            flexDirection: 'column',
            gap: 8,
            borderBottom: hasStats ? '1px solid rgba(255, 255, 255, 0.08)' : 'none',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 9 }}>
              <span
                style={{
                  width: 24,
                  height: 24,
                  borderRadius: '50%',
                  border: `2px solid ${badgeColor}`,
                  color: badgeColor,
                  fontSize: 12,
                  fontWeight: 800,
                  display: 'inline-flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  fontVariantNumeric: 'tabular-nums',
                }}
              >
                {info.level}
              </span>
              <div style={{ display: 'flex', alignItems: 'baseline', gap: 8 }}>
                <span
                  style={{
                    fontSize: 16,
                    fontWeight: 700,
                    fontFamily: WIDEPEEK_THEME.numericFamily,
                    color: WIDEPEEK_THEME.textPrimary,
                    fontVariantNumeric: 'tabular-nums',
                  }}
                >
                  {elo.toLocaleString()} Elo
                </span>
                {lastMatchDelta !== null && (
                  <span
                    style={{
                      fontSize: 12,
                      fontWeight: 700,
                      fontFamily: WIDEPEEK_THEME.numericFamily,
                      fontVariantNumeric: 'tabular-nums',
                      color: deltaPositive ? WIDEPEEK_THEME.positive : WIDEPEEK_THEME.negative,
                    }}
                  >
                    {deltaPositive ? `+${lastMatchDelta}` : `${lastMatchDelta}`} last
                  </span>
                )}
              </div>
            </div>
            <span style={{ fontSize: 12, color: WIDEPEEK_THEME.textMuted, fontVariantNumeric: 'tabular-nums' }}>
              Min L{info.level}: <strong style={{ color: WIDEPEEK_THEME.textSecondary }}>{info.currentMinElo.toLocaleString()}</strong>
            </span>
          </div>

          <div style={{ height: 5, width: '100%', background: '#24252A', borderRadius: 999, overflow: 'hidden' }}>
            <div
              style={{
                height: '100%',
                width: `${Math.max(4, Math.min(100, info.progressPct))}%`,
                background: info.isChallenger ? WIDEPEEK_THEME.accent : badgeColor,
                borderRadius: 999,
              }}
            />
          </div>

          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              fontSize: 12,
              color: WIDEPEEK_THEME.textSecondary,
            }}
          >
            <span>{targetSummary}</span>
            {info.nextLevelElo !== null && (
              <span
                style={{
                  fontFamily: WIDEPEEK_THEME.numericFamily,
                  fontVariantNumeric: 'tabular-nums',
                  color: WIDEPEEK_THEME.textMuted,
                }}
              >
                Target {info.nextLevelElo.toLocaleString()}
              </span>
            )}
          </div>
        </div>
      )}

      {hasStats && summary && (
        <div>
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 8,
              padding: '10px 16px 6px',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              <span style={{ fontSize: 12, fontWeight: 600, color: WIDEPEEK_THEME.textSecondary }}>
                Last {summary.matchesCount} CS2 matches
              </span>
              {summary.streakType && summary.streakCount >= 2 && (
                <span
                  style={{
                    fontSize: 11,
                    fontWeight: 700,
                    padding: '1px 6px',
                    borderRadius: 4,
                    background: summary.streakType === 'W' ? WIDEPEEK_THEME.positiveSoft : WIDEPEEK_THEME.negativeSoft,
                    color: summary.streakType === 'W' ? WIDEPEEK_THEME.positive : WIDEPEEK_THEME.negative,
                  }}
                >
                  {summary.streakType}
                  {summary.streakCount} streak
                </span>
              )}
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 3 }} aria-label="Recent 10 match form">
              {summary.recentResults.slice(0, 10).map((won, index) => (
                <span
                  key={index}
                  title={won ? 'Win' : 'Loss'}
                  style={{
                    width: 4,
                    height: 12,
                    borderRadius: 2,
                    background: won ? WIDEPEEK_THEME.positive : WIDEPEEK_THEME.negative,
                    opacity: 0.8,
                  }}
                />
              ))}
            </div>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(5, minmax(0, 1fr))', padding: '4px 4px 10px' }}>
            {metrics.map((metric, idx) => {
              let valColor: string = WIDEPEEK_THEME.textPrimary;
              if (metric.good) valColor = WIDEPEEK_THEME.positive;
              else if (metric.bad) valColor = WIDEPEEK_THEME.negative;
              return (
                <div
                  key={metric.label}
                  style={{
                    padding: '2px 14px',
                    borderLeft: idx > 0 ? '1px solid rgba(255, 255, 255, 0.05)' : 'none',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 1,
                  }}
                >
                  <span
                    style={{
                      fontSize: 16,
                      fontWeight: 700,
                      fontFamily: WIDEPEEK_THEME.numericFamily,
                      fontVariantNumeric: 'tabular-nums',
                      letterSpacing: '-0.01em',
                      color: valColor,
                      lineHeight: 1.25,
                    }}
                  >
                    {metric.value}
                  </span>
                  <span
                    style={{
                      fontSize: 11,
                      fontWeight: 600,
                      color: WIDEPEEK_THEME.textMuted,
                    }}
                  >
                    {metric.label}
                  </span>
                </div>
              );
            })}
          </div>

          {topMaps.length > 0 && (
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 14,
                flexWrap: 'wrap',
                padding: '8px 16px',
                borderTop: '1px solid rgba(255, 255, 255, 0.07)',
                fontSize: 12,
                color: WIDEPEEK_THEME.textSecondary,
              }}
            >
              <span style={{ color: WIDEPEEK_THEME.textMuted }}>Top maps</span>
              {topMaps.map((m) => (
                <span key={m.map} style={{ fontVariantNumeric: 'tabular-nums' }}>
                  <strong style={{ color: WIDEPEEK_THEME.textPrimary, fontWeight: 600 }}>
                    {formatMapLabel(m.map)}
                  </strong>{' '}
                  {m.matches}g · {m.winRate.toFixed(0)}% · {m.kdRatio.toFixed(2)} KD
                </span>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
