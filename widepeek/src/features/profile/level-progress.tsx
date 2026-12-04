import React from 'react';
import { getLevelProgress } from '../../faceit/elo.ts';
import { WIDEPEEK_THEME } from '../../ui/theme.ts';

export interface LevelProgressProps {
  elo: number;
  region: string;
  challengerCutoff: number | null;
  lastMatchDelta: number | null;
  compact?: boolean;
}

function levelColor(level: number): string {
  if (level >= 10) {
    return '#EF4444';
  }
  if (level >= 8) {
    return '#FF5500';
  }
  if (level >= 4) {
    return '#FACC15';
  }
  if (level >= 2) {
    return '#22C55E';
  }
  return '#A1A1AA';
}

export function LevelProgressWidget({
  elo,
  region,
  challengerCutoff,
  lastMatchDelta,
  compact = false,
}: LevelProgressProps): React.ReactElement {
  const info = getLevelProgress(elo, challengerCutoff);
  const badgeColor = levelColor(info.level);
  const deltaPositive = (lastMatchDelta ?? 0) >= 0;

  let targetSummary = `Level 10 floor (${info.currentMinElo.toLocaleString()}+)`;
  if (info.isChallenger) {
    targetSummary = `Challenger · ${region} Top 1,000`;
  } else if (info.nextLevelElo !== null) {
    targetSummary = `${info.eloNeeded.toLocaleString()} Elo to ${info.nextTargetLabel}`;
  }

  return (
    <div
      style={{
        background: WIDEPEEK_THEME.surfacePrimary,
        border: `1px solid ${WIDEPEEK_THEME.borderSubtle}`,
        borderRadius: 8,
        padding: compact ? '10px 12px' : '11px 16px',
        margin: compact ? '6px 0' : '0 0 10px',
        display: 'flex',
        flexDirection: 'column',
        gap: 8,
      }}
    >
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          flexWrap: 'wrap',
          gap: 8,
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 9, minWidth: 0 }}>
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
              flexShrink: 0,
              fontVariantNumeric: 'tabular-nums',
            }}
          >
            {info.level}
          </span>
          <div style={{ display: 'flex', alignItems: 'baseline', flexWrap: 'wrap', gap: 8, minWidth: 0 }}>
            <span
              style={{
                fontSize: compact ? 15 : 16,
                fontWeight: 700,
                fontFamily: WIDEPEEK_THEME.numericFamily,
                color: WIDEPEEK_THEME.textPrimary,
                fontVariantNumeric: 'tabular-nums',
                whiteSpace: 'nowrap',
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
                  whiteSpace: 'nowrap',
                  color: deltaPositive ? WIDEPEEK_THEME.positive : WIDEPEEK_THEME.negative,
                }}
              >
                {deltaPositive ? `+${lastMatchDelta}` : `${lastMatchDelta}`} last
              </span>
            )}
          </div>
        </div>
        <span
          style={{
            fontSize: 12,
            color: WIDEPEEK_THEME.textMuted,
            fontVariantNumeric: 'tabular-nums',
            whiteSpace: 'nowrap',
          }}
        >
          Min L{info.level}: <strong style={{ color: WIDEPEEK_THEME.textSecondary }}>{info.currentMinElo.toLocaleString()}</strong>
        </span>
      </div>

      <div
        style={{
          height: 5,
          width: '100%',
          background: '#24252A',
          borderRadius: 999,
          overflow: 'hidden',
        }}
      >
        <div
          style={{
            height: '100%',
            width: `${Math.max(4, Math.min(100, info.progressPct))}%`,
            background: info.isChallenger ? WIDEPEEK_THEME.accent : badgeColor,
            borderRadius: 999,
            transition: 'width 200ms ease',
          }}
        />
      </div>

      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          flexWrap: 'wrap',
          gap: 6,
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
              whiteSpace: 'nowrap',
            }}
          >
            Target {info.nextLevelElo.toLocaleString()}
          </span>
        )}
      </div>
    </div>
  );
}
