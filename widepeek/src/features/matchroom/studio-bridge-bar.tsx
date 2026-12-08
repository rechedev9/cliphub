import React from 'react';
import { WIDEPEEK_THEME } from '../../ui/theme.ts';

export interface StudioBridgeBarProps {
  studioUrl: string;
  maxWidth?: number;
}

const BRIDGE_CSS = `
.wp-studio-btn {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  padding: 7px 14px;
  border-radius: 6px;
  border: 1px solid ${WIDEPEEK_THEME.accentBorder};
  background: ${WIDEPEEK_THEME.accentSoft};
  color: ${WIDEPEEK_THEME.textPrimary};
  font-size: 12px;
  font-weight: 700;
  text-decoration: none;
  cursor: pointer;
  white-space: nowrap;
  transition: background-color 120ms ease, border-color 120ms ease;
}
.wp-studio-btn:hover {
  background: rgba(255, 85, 0, 0.24);
  border-color: ${WIDEPEEK_THEME.accent};
}
.wp-studio-btn:focus-visible {
  outline: 2px solid ${WIDEPEEK_THEME.accent};
  outline-offset: 2px;
}
`;

export function StudioBridgeBar({
  studioUrl,
  maxWidth = 1248,
}: StudioBridgeBarProps): React.ReactElement {
  return (
    <div
      style={{
        background: '#16171B',
        border: `1px solid ${WIDEPEEK_THEME.borderSubtle}`,
        borderRadius: 8,
        margin: '0 auto 12px',
        padding: '10px 16px',
        width: '100%',
        maxWidth,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        gap: 12,
        flexWrap: 'wrap',
        fontFamily: WIDEPEEK_THEME.fontFamily,
      }}
    >
      <style>{BRIDGE_CSS}</style>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 2, minWidth: 0 }}>
        <span style={{ fontSize: 13, fontWeight: 700, color: WIDEPEEK_THEME.textPrimary }}>
          SocialPro Studio
        </span>
        <span style={{ fontSize: 11, color: WIDEPEEK_THEME.textMuted }}>
          Opens locally via socialpro:// link with zero telemetry.
        </span>
      </div>
      <a className="wp-studio-btn" href={studioUrl} rel="noopener noreferrer">
        Create Short in Studio
      </a>
    </div>
  );
}
