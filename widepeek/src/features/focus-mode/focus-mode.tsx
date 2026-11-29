import React from 'react';
import { mountShadowWidget, type MountedShadowWidget } from '../../ui/shadow-mount.tsx';
import { WIDEPEEK_THEME } from '../../ui/theme.ts';

const FOCUS_STYLE_ID = 'widepeek-focus-mode-style';
const FOCUS_PILL_ID = 'widepeek-focus-pill';

const FOCUS_BASE_CSS = `
[data-testid="promo-banner"],
[data-testid="ad-container"],
[data-testid="upgrade-banner"],
[data-testid="mission-banner"],
[data-testid="social-feed"],
[data-testid="matchroom-ads"],
[data-widepeek-focus-hide="true"] {
  display: none !important;
}
`;

const FOCUS_LIVE_MATCH_CSS = `
[name="roster1"],
[name="roster2"],
[data-widepeek-id="widepeek-team-elo"] {
  filter: blur(10px) !important;
  opacity: 0.2 !important;
  pointer-events: none !important;
  transition: filter 160ms ease, opacity 160ms ease !important;
}
`;

let pillMount: MountedShadowWidget | null = null;

function FocusPill({ onDisable }: { onDisable: () => void }): React.ReactElement {
  return (
    <div
      style={{
        position: 'fixed',
        bottom: 18,
        left: 18,
        zIndex: 2147483000,
        display: 'inline-flex',
        alignItems: 'center',
        gap: 10,
        padding: '6px 10px 6px 12px',
        borderRadius: 999,
        background: WIDEPEEK_THEME.surfaceElevated,
        border: `1px solid ${WIDEPEEK_THEME.borderStrong}`,
        boxShadow: '0 10px 28px rgba(0, 0, 0, 0.6)',
        fontSize: 11.5,
        color: WIDEPEEK_THEME.textSecondary,
      }}
    >
      <span
        style={{
          width: 7,
          height: 7,
          borderRadius: '50%',
          background: WIDEPEEK_THEME.accent,
        }}
      />
      <span style={{ fontWeight: 600, color: WIDEPEEK_THEME.textPrimary }}>Focus Mode</span>
      <button
        type="button"
        onClick={onDisable}
        style={{
          border: `1px solid ${WIDEPEEK_THEME.borderStrong}`,
          background: 'rgba(255, 255, 255, 0.05)',
          color: WIDEPEEK_THEME.textSecondary,
          fontSize: 10.5,
          fontWeight: 600,
          padding: '2px 8px',
          borderRadius: 999,
          cursor: 'pointer',
        }}
      >
        Disable
      </button>
    </div>
  );
}

export function applyFocusMode(
  enabled: boolean,
  isLiveMatch = false,
  onDisable?: () => void,
): void {
  const existing = document.getElementById(FOCUS_STYLE_ID);
  if (enabled) {
    const css = isLiveMatch ? `${FOCUS_BASE_CSS}\n${FOCUS_LIVE_MATCH_CSS}` : FOCUS_BASE_CSS;
    if (existing) {
      if (existing.textContent !== css) {
        existing.textContent = css;
      }
    } else {
      const style = document.createElement('style');
      style.id = FOCUS_STYLE_ID;
      style.textContent = css;
      (document.head ?? document.documentElement).appendChild(style);
    }
    document.documentElement.setAttribute('data-widepeek-focus', isLiveMatch ? 'live' : 'on');

    if (onDisable) {
      const node = <FocusPill onDisable={onDisable} />;
      if (pillMount && document.contains(pillMount.host)) {
        pillMount.update(node);
      } else {
        pillMount?.unmount();
        pillMount = mountShadowWidget(FOCUS_PILL_ID, document.body, 'fixed', node);
      }
    }
  } else {
    existing?.remove();
    document.documentElement.removeAttribute('data-widepeek-focus');
    pillMount?.unmount();
    pillMount = null;
  }
}
