import React from 'react';
import type { FaceitUserProfile } from '../../faceit/types.ts';
import { FlagIcon } from '../../ui/flag-icon.tsx';
import { WIDEPEEK_THEME } from '../../ui/theme.ts';

export interface PartyInviteBadgeProps {
  profile: FaceitUserProfile;
}

export function PartyInviteBadge({ profile }: PartyInviteBadgeProps): React.ReactElement | null {
  const cs2 = profile.games.cs2;
  if (!cs2) {
    return null;
  }
  return (
    <div
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        flexWrap: 'wrap',
        gap: 6,
        maxWidth: '100%',
        marginTop: 4,
        padding: '3px 8px',
        borderRadius: 5,
        background: WIDEPEEK_THEME.surfaceElevated,
        border: `1px solid ${WIDEPEEK_THEME.borderSubtle}`,
        fontSize: 12,
        lineHeight: 1.25,
        color: WIDEPEEK_THEME.textSecondary,
      }}
    >
      <FlagIcon code={profile.country} />
      <span
        style={{
          color: WIDEPEEK_THEME.textPrimary,
          fontWeight: 700,
          fontFamily: WIDEPEEK_THEME.numericFamily,
          fontVariantNumeric: 'tabular-nums',
          whiteSpace: 'nowrap',
        }}
      >
        {cs2.faceit_elo.toLocaleString()} Elo
      </span>
      <span style={{ color: WIDEPEEK_THEME.accent, fontWeight: 700, whiteSpace: 'nowrap' }}>
        Lvl {cs2.skill_level}
      </span>
    </div>
  );
}
