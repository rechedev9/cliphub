import { useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { CS2_MAP_LABELS } from '../faceit/endpoints';
import type { EncountersIndexStatus } from '../faceit/types';
import { buildFeedbackUrl, detectBrowserLabel } from '../lib/links';
import {
  MAX_ENCOUNTERS_LIMIT,
  MIN_ENCOUNTERS_LIMIT,
  type WidepeekFeatureFlags,
  type WidepeekSettings,
} from '../storage/settings';
import { WIDEPEEK_THEME } from './theme';

export type SettingsTabId = 'matchroom' | 'profile' | 'automation';

export interface SettingsPanelProps {
  settings: WidepeekSettings;
  onChange: (next: WidepeekSettings) => void;
  encountersStatus: EncountersIndexStatus | null;
  onResyncEncounters: () => void;
  version: string;
  onClose?: () => void;
}

interface ToggleItem {
  key: keyof WidepeekFeatureFlags;
  label: string;
  description: string;
  badge?: 'safe' | 'opt-in';
}

interface ToggleSection {
  title: string;
  items: readonly ToggleItem[];
}

const MATCHROOM_SECTIONS: readonly ToggleSection[] = [
  {
    title: 'Team & Veto',
    items: [
      {
        key: 'matchroomTeamElo',
        label: 'Team Elo & Win Prediction',
        description: 'Average Elo, total matches, win odds, and +/- Elo preview.',
      },
      {
        key: 'matchroomTeamStats',
        label: 'Team Average Stats',
        description: 'Combined last-30 Win%, K/D, K/R, and ADR per team.',
      },
      {
        key: 'matchroomMapVetoStats',
        label: 'Map Veto Stats & Smart Hints',
        description: 'Last-30 map stats with most-played stars and BAN/PICK hints.',
      },
    ],
  },
  {
    title: 'Player Cards',
    items: [
      {
        key: 'matchroomPlayerStats',
        label: 'Extended Player Stats (5v5)',
        description: 'Last-30 5v5 Win%, K/D/A, K/D, K/R, ADR, HS%, streaks, and map stats.',
      },
      {
        key: 'matchroomCountryFlags',
        label: 'Player Country Flags',
        description: 'Displays player country flags on matchroom cards.',
      },
      {
        key: 'matchroomTotalMatches',
        label: 'Total Lifetime CS2 Matches',
        description: 'Shows each player’s lifetime FACEIT CS2 match count.',
      },
      {
        key: 'matchroomSmurfBadge',
        label: 'Fresh Account Indicator',
        description: 'Flags low-match accounts with unusually high win rate and K/D.',
      },
      {
        key: 'matchroomEncounters',
        label: 'Encounters',
        description: 'Past matches played with or against players in the room.',
      },
      {
        key: 'matchroomStacks',
        label: 'Party & Stack Labels',
        description: 'Identifies premade groups inside each roster.',
      },
      {
        key: 'matchroomSteamLinks',
        label: 'Quick Steam Links',
        description: 'Steam icon on player cards to open profiles directly.',
      },
    ],
  },
  {
    title: 'Room & Focus',
    items: [
      {
        key: 'partyInviteDetails',
        label: 'Party Invite Details',
        description: 'Country flag, exact Elo, and level on invite lists.',
      },
      {
        key: 'focusMode',
        label: 'Focus Mode',
        description: 'Hides teams, Elo, stats, and banners in live matches to stay focused.',
      },
      {
        key: 'studioBridgeEnabled',
        label: "Show 'Create Short in Studio' on finished matches",
        description: 'Opens a local socialpro:// link on finished CS2 matches. Sends zero telemetry.',
        badge: 'opt-in',
      },
    ],
  },
];

const PROFILE_SECTIONS: readonly ToggleSection[] = [
  {
    title: 'Match History',
    items: [
      {
        key: 'historyEloDelta',
        label: 'Elo Delta in History & Sidebar',
        description: 'Displays +/- Elo per CS2 match in history and sidebar.',
      },
      {
        key: 'historyActionButtons',
        label: 'Match History Demo & New-Tab Buttons',
        description: 'Adds 1-click Demo download and open-in-new-tab buttons.',
      },
      {
        key: 'historyLast30Highlight',
        label: 'Last 30 Matches Window',
        description: 'Subtly marks the recent 30-match window in history.',
      },
    ],
  },
  {
    title: 'Profile & Interface',
    items: [
      {
        key: 'levelProgress',
        label: 'Level & Challenger Progress',
        description: 'Minimum Elo floor and distance to next level or Challenger.',
      },
      {
        key: 'profileExtendedStats',
        label: 'Extended Profile Stats',
        description: 'Recent ADR, K/D, K/R, form bars, and top maps on profiles.',
      },
      {
        key: 'floatingSettingsButton',
        label: 'Floating Settings Tab',
        description: 'Draggable edge button on FACEIT for quick settings.',
      },
    ],
  },
];

const AUTOMATION_TOGGLES: readonly ToggleItem[] = [
  {
    key: 'autoCopyServerData',
    label: 'Auto-Copy Connect Command',
    description: 'Copies the server connect command automatically when ready.',
    badge: 'safe',
  },
  {
    key: 'autoConnectServer',
    label: 'Auto-Connect with Anti-Cheat',
    description: 'Automatically connects to CS2 server after cancelable delay.',
    badge: 'opt-in',
  },
  {
    key: 'autoReadyUp',
    label: 'Auto Ready-Up',
    description: 'Automatically accepts match ready dialogs after cancelable delay.',
    badge: 'opt-in',
  },
  {
    key: 'autoAcceptPartyInvites',
    label: 'Auto-Accept Party Invites',
    description: 'Automatically accepts incoming party invites after cancelable delay.',
    badge: 'opt-in',
  },
  {
    key: 'autoVetoMaps',
    label: 'Auto Ban Map Veto',
    description: 'Bans lowest-priority maps on your captain turn.',
    badge: 'opt-in',
  },
  {
    key: 'autoVetoServers',
    label: 'Auto Ban Server Veto',
    description: 'Bans lowest-priority servers on your captain turn.',
    badge: 'opt-in',
  },
];

const SCOPED_CSS = `
.wp-panel {
  display: flex;
  flex-direction: column;
  height: 100%;
  background: ${WIDEPEEK_THEME.surfacePrimary};
  color: ${WIDEPEEK_THEME.textPrimary};
  font-family: ${WIDEPEEK_THEME.fontFamily};
  font-size: 13px;
  line-height: 1.4;
}
.wp-scroll {
  flex: 1;
  overflow-y: auto;
  scrollbar-width: thin;
  scrollbar-color: rgba(255,255,255,0.16) transparent;
}
.wp-scroll::-webkit-scrollbar { width: 5px; }
.wp-scroll::-webkit-scrollbar-thumb {
  background: rgba(255,255,255,0.16);
  border-radius: 999px;
}
.wp-section-title {
  padding: 8px 16px 6px;
  font-size: 11px;
  font-weight: 700;
  letter-spacing: 0.06em;
  text-transform: uppercase;
  color: ${WIDEPEEK_THEME.textMuted};
  background: rgba(255, 255, 255, 0.02);
  border-bottom: 1px solid ${WIDEPEEK_THEME.borderSubtle};
}
.wp-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 9px 16px;
  border-bottom: 1px solid ${WIDEPEEK_THEME.borderSubtle};
}
.wp-row:last-child { border-bottom: none; }
.wp-tab {
  flex: 1;
  padding: 9px 6px;
  border: none;
  border-bottom: 2px solid transparent;
  background: transparent;
  color: ${WIDEPEEK_THEME.textMuted};
  font-size: 12px;
  font-weight: 600;
  cursor: pointer;
  transition: color 120ms ease, border-color 120ms ease;
}
.wp-tab:hover { color: ${WIDEPEEK_THEME.textPrimary}; }
.wp-tab-active {
  color: ${WIDEPEEK_THEME.textPrimary};
  border-bottom-color: ${WIDEPEEK_THEME.accent};
}
.wp-btn {
  border: 1px solid ${WIDEPEEK_THEME.borderStrong};
  background: rgba(255,255,255,0.03);
  color: ${WIDEPEEK_THEME.textSecondary};
  border-radius: 6px;
  cursor: pointer;
  transition: background 120ms ease, color 120ms ease, border-color 120ms ease;
}
.wp-btn:hover:not(:disabled) {
  background: ${WIDEPEEK_THEME.surfaceHover};
  color: ${WIDEPEEK_THEME.textPrimary};
}
.wp-btn:disabled { opacity: 0.4; cursor: default; }
.wp-range {
  width: 100%;
  accent-color: ${WIDEPEEK_THEME.accent};
  cursor: pointer;
}
.wp-tab:focus-visible,
.wp-btn:focus-visible,
.wp-range:focus-visible,
.wp-switch:focus-visible,
.wp-feedback-link:focus-visible {
  outline: 2px solid ${WIDEPEEK_THEME.accent};
  outline-offset: 2px;
}
`;

export function WidepeekLogo({ size = 20 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" fill="none" aria-hidden="true">
      <rect x="1" y="1" width="30" height="30" rx="7" fill="#1A1B1F" stroke="rgba(255,255,255,0.14)" strokeWidth="1.5" />
      <path d="M7.5 11.5L11.5 22L16 14L20.5 22L24.5 11.5" stroke="#F4F4F5" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
      <circle cx="16" cy="9.2" r="2" fill={WIDEPEEK_THEME.accent} />
    </svg>
  );
}

function SwitchControl({
  checked,
  label,
  onClick,
}: {
  checked: boolean;
  label: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      role="switch"
      className="wp-switch"
      aria-checked={checked}
      aria-label={label}
      onClick={onClick}
      style={{
        position: 'relative',
        width: 32,
        height: 18,
        borderRadius: 999,
        border: checked ? '1px solid rgba(255, 85, 0, 0.9)' : '1px solid rgba(255, 255, 255, 0.1)',
        background: checked ? WIDEPEEK_THEME.accent : '#25262B',
        cursor: 'pointer',
        padding: 0,
        flexShrink: 0,
        transition: 'background-color 140ms ease, border-color 140ms ease',
      }}
    >
      <span
        style={{
          position: 'absolute',
          top: 1,
          left: checked ? 15 : 1,
          width: 14,
          height: 14,
          borderRadius: '50%',
          background: checked ? '#FFFFFF' : '#A1A1AA',
          boxShadow: '0 1px 2px rgba(0, 0, 0, 0.4)',
          transition: 'left 140ms ease, background-color 140ms ease',
        }}
      />
    </button>
  );
}

function ToggleRow({
  item,
  checked,
  onToggle,
}: {
  item: ToggleItem;
  checked: boolean;
  onToggle: (key: keyof WidepeekFeatureFlags, next: boolean) => void;
}) {
  return (
    <div className="wp-row">
      <div style={{ flex: 1, minWidth: 0 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
          <span style={{ fontWeight: 600, fontSize: 13, color: WIDEPEEK_THEME.textPrimary }}>
            {item.label}
          </span>
          {item.badge === 'safe' ? (
            <span
              style={{
                fontSize: 11,
                fontWeight: 600,
                padding: '1px 6px',
                borderRadius: 4,
                background: WIDEPEEK_THEME.positiveSoft,
                color: WIDEPEEK_THEME.positive,
              }}
            >
              Default
            </span>
          ) : null}
          {item.badge === 'opt-in' ? (
            <span
              style={{
                fontSize: 11,
                fontWeight: 600,
                padding: '1px 6px',
                borderRadius: 4,
                background: 'rgba(255,255,255,0.07)',
                color: WIDEPEEK_THEME.textSecondary,
              }}
            >
              Opt-in
            </span>
          ) : null}
        </div>
        <div style={{ marginTop: 2, fontSize: 12, color: WIDEPEEK_THEME.textMuted, lineHeight: 1.4 }}>
          {item.description}
        </div>
      </div>

      <SwitchControl checked={checked} label={item.label} onClick={() => onToggle(item.key, !checked)} />
    </div>
  );
}

function DelaySliderRow({
  label,
  valueSec,
  min,
  max,
  onChange,
}: {
  label: string;
  valueSec: number;
  min: number;
  max: number;
  onChange: (next: number) => void;
}) {
  return (
    <div style={{ padding: '8px 16px', borderBottom: `1px solid ${WIDEPEEK_THEME.borderSubtle}` }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12, marginBottom: 4 }}>
        <span style={{ color: WIDEPEEK_THEME.textSecondary }}>{label}</span>
        <span
          style={{
            fontFamily: WIDEPEEK_THEME.numericFamily,
            fontVariantNumeric: 'tabular-nums',
            color: WIDEPEEK_THEME.textPrimary,
            fontWeight: 700,
          }}
        >
          {valueSec}s
        </span>
      </div>
      <input
        type="range"
        className="wp-range"
        min={min}
        max={max}
        step={1}
        value={valueSec}
        aria-label={label}
        onChange={(e) => onChange(Number(e.target.value))}
      />
    </div>
  );
}

function PriorityList({
  title,
  items,
  formatLabel,
  onMove,
}: {
  title: string;
  items: readonly string[];
  formatLabel: (item: string) => string;
  onMove: (index: number, direction: -1 | 1) => void;
}) {
  return (
    <div style={{ padding: '12px 16px', borderBottom: `1px solid ${WIDEPEEK_THEME.borderSubtle}` }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 3 }}>
        <span style={{ fontWeight: 600, fontSize: 13, color: WIDEPEEK_THEME.textPrimary }}>{title}</span>
        <span style={{ fontSize: 11, color: WIDEPEEK_THEME.textMuted }}>Bans start from bottom</span>
      </div>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 3, marginTop: 8 }}>
        {items.map((item, idx) => (
          <div
            key={item}
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              padding: '5px 8px',
              borderRadius: 5,
              background: WIDEPEEK_THEME.surfaceElevated,
              border: `1px solid ${WIDEPEEK_THEME.borderSubtle}`,
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <span
                style={{
                  fontSize: 11,
                  fontFamily: WIDEPEEK_THEME.numericFamily,
                  fontVariantNumeric: 'tabular-nums',
                  color: WIDEPEEK_THEME.textMuted,
                  width: 20,
                }}
              >
                {idx + 1}.
              </span>
              <span style={{ fontSize: 12, fontWeight: 600, color: WIDEPEEK_THEME.textPrimary }}>
                {formatLabel(item)}
              </span>
            </div>
            <div style={{ display: 'flex', gap: 4 }}>
              <button
                type="button"
                className="wp-btn"
                disabled={idx === 0}
                aria-label={`Move ${formatLabel(item)} up`}
                onClick={() => onMove(idx, -1)}
                style={{ width: 22, height: 20, fontSize: 10 }}
              >
                ▲
              </button>
              <button
                type="button"
                className="wp-btn"
                disabled={idx === items.length - 1}
                aria-label={`Move ${formatLabel(item)} down`}
                onClick={() => onMove(idx, 1)}
                style={{ width: 22, height: 20, fontSize: 10 }}
              >
                ▼
              </button>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

function reorderList(items: readonly string[], index: number, direction: -1 | 1): string[] {
  const nextIndex = index + direction;
  if (nextIndex < 0 || nextIndex >= items.length) {
    return [...items];
  }
  const copy = [...items];
  const current = copy[index];
  copy[index] = copy[nextIndex];
  copy[nextIndex] = current;
  return copy;
}

const SETTINGS_TABS: ReadonlyArray<{ id: SettingsTabId; label: string }> = [
  { id: 'matchroom', label: 'Matchroom' },
  { id: 'profile', label: 'Profile' },
  { id: 'automation', label: 'Automation' },
];

export function SettingsPanel({
  settings,
  onChange,
  encountersStatus,
  onResyncEncounters,
  version,
  onClose,
}: SettingsPanelProps) {
  const [activeTab, setActiveTab] = useState<SettingsTabId>('matchroom');
  const tabRefs = useRef<Partial<Record<SettingsTabId, HTMLButtonElement | null>>>({});
  const feedbackUrl = useMemo(() => buildFeedbackUrl(version, detectBrowserLabel()), [version]);

  const handleTabKeyDown = (event: KeyboardEvent<HTMLButtonElement>, currentIndex: number) => {
    let nextIndex = -1;
    if (event.key === 'ArrowRight') {
      nextIndex = (currentIndex + 1) % SETTINGS_TABS.length;
    } else if (event.key === 'ArrowLeft') {
      nextIndex = (currentIndex - 1 + SETTINGS_TABS.length) % SETTINGS_TABS.length;
    } else if (event.key === 'Home') {
      nextIndex = 0;
    } else if (event.key === 'End') {
      nextIndex = SETTINGS_TABS.length - 1;
    }
    if (nextIndex < 0) {
      return;
    }
    event.preventDefault();
    const nextTab = SETTINGS_TABS[nextIndex];
    setActiveTab(nextTab.id);
    tabRefs.current[nextTab.id]?.focus();
  };

  const handleToggle = (key: keyof WidepeekFeatureFlags, next: boolean) => {
    onChange({
      ...settings,
      features: { ...settings.features, [key]: next },
    });
  };

  const isSyncing = encountersStatus?.syncing === true;
  let syncText = 'Not synced yet';
  if (encountersStatus) {
    syncText = isSyncing
      ? `Indexing ${encountersStatus.indexedMatches}/${encountersStatus.targetMatches}...`
      : `${encountersStatus.indexedMatches} matches indexed`;
  }

  return (
    <div className="wp-panel">
      <style>{SCOPED_CSS}</style>

      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          padding: '12px 16px',
          borderBottom: `1px solid ${WIDEPEEK_THEME.borderSubtle}`,
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 9 }}>
          <WidepeekLogo size={22} />
          <div>
            <div style={{ fontSize: 14, fontWeight: 700, letterSpacing: '-0.01em' }}>Widepeek</div>
            <div style={{ fontSize: 11, color: WIDEPEEK_THEME.textMuted }}>
              {settings.enabled ? 'CS2 FACEIT Companion' : 'Paused'}
            </div>
          </div>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <SwitchControl
            checked={settings.enabled}
            label="Enable Widepeek extension"
            onClick={() => onChange({ ...settings, enabled: !settings.enabled })}
          />
          {onClose ? (
            <button
              type="button"
              className="wp-btn"
              aria-label="Close Widepeek settings"
              onClick={onClose}
              style={{
                width: 26,
                height: 26,
                fontSize: 14,
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              ✕
            </button>
          ) : null}
        </div>
      </div>

      <div
        role="tablist"
        aria-label="Settings sections"
        style={{
          display: 'flex',
          borderBottom: `1px solid ${WIDEPEEK_THEME.borderSubtle}`,
          padding: '0 8px',
        }}
      >
        {SETTINGS_TABS.map((tab, idx) => (
          <button
            key={tab.id}
            ref={(el) => {
              tabRefs.current[tab.id] = el;
            }}
            id={`wp-tab-${tab.id}`}
            type="button"
            role="tab"
            aria-selected={activeTab === tab.id}
            aria-controls={`wp-tabpanel-${tab.id}`}
            tabIndex={activeTab === tab.id ? 0 : -1}
            className={activeTab === tab.id ? 'wp-tab wp-tab-active' : 'wp-tab'}
            onClick={() => setActiveTab(tab.id)}
            onKeyDown={(e) => handleTabKeyDown(e, idx)}
          >
            {tab.label}
          </button>
        ))}
      </div>

      <div
        className="wp-scroll"
        role="tabpanel"
        id={`wp-tabpanel-${activeTab}`}
        aria-labelledby={`wp-tab-${activeTab}`}
        style={{ opacity: settings.enabled ? 1 : 0.45 }}
      >
        {activeTab === 'matchroom' &&
          MATCHROOM_SECTIONS.map((section) => (
            <div key={section.title}>
              <div className="wp-section-title">{section.title}</div>
              {section.items.map((item) => (
                <ToggleRow
                  key={item.key}
                  item={item}
                  checked={settings.features[item.key]}
                  onToggle={handleToggle}
                />
              ))}
            </div>
          ))}

        {activeTab === 'profile' && (
          <>
            {PROFILE_SECTIONS.map((section) => (
              <div key={section.title}>
                <div className="wp-section-title">{section.title}</div>
                {section.items.map((item) => (
                  <ToggleRow
                    key={item.key}
                    item={item}
                    checked={settings.features[item.key]}
                    onToggle={handleToggle}
                  />
                ))}
              </div>
            ))}
            <div className="wp-section-title">Encounters Storage</div>
            <div style={{ padding: '12px 16px' }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8 }}>
                <div>
                  <div style={{ fontSize: 13, fontWeight: 600 }}>Encounters History Index</div>
                  <div style={{ fontSize: 12, color: WIDEPEEK_THEME.textMuted }}>{syncText}</div>
                </div>
                <button
                  type="button"
                  className="wp-btn"
                  disabled={isSyncing}
                  onClick={onResyncEncounters}
                  style={{ padding: '4px 10px', fontSize: 12, fontWeight: 600 }}
                >
                  {isSyncing ? 'Syncing...' : 'Re-index'}
                </button>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12, color: WIDEPEEK_THEME.textSecondary, marginBottom: 4 }}>
                <span>Indexed CS2 matches</span>
                <span
                  style={{
                    fontFamily: WIDEPEEK_THEME.numericFamily,
                    fontVariantNumeric: 'tabular-nums',
                    fontWeight: 700,
                    color: WIDEPEEK_THEME.textPrimary,
                  }}
                >
                  {settings.encountersMatchLimit}
                </span>
              </div>
              <input
                type="range"
                className="wp-range"
                min={MIN_ENCOUNTERS_LIMIT}
                max={MAX_ENCOUNTERS_LIMIT}
                step={10}
                value={settings.encountersMatchLimit}
                aria-label="Encounters match limit"
                onChange={(e) =>
                  onChange({ ...settings, encountersMatchLimit: Number(e.target.value) })
                }
              />
            </div>
          </>
        )}

        {activeTab === 'automation' && (
          <>
            <div className="wp-section-title">Actions</div>
            {AUTOMATION_TOGGLES.map((item) => (
              <ToggleRow
                key={item.key}
                item={item}
                checked={settings.features[item.key]}
                onToggle={handleToggle}
              />
            ))}

            <div className="wp-section-title">Countdown Delays</div>
            <DelaySliderRow
              label="Auto-Ready delay (cancelable)"
              valueSec={settings.autoReadyDelaySec}
              min={1}
              max={10}
              onChange={(v) => onChange({ ...settings, autoReadyDelaySec: v })}
            />
            <DelaySliderRow
              label="Auto-Party delay (cancelable)"
              valueSec={settings.autoPartyDelaySec}
              min={1}
              max={10}
              onChange={(v) => onChange({ ...settings, autoPartyDelaySec: v })}
            />
            <DelaySliderRow
              label="Auto-Connect delay (cancelable)"
              valueSec={settings.autoConnectDelaySec}
              min={1}
              max={120}
              onChange={(v) => onChange({ ...settings, autoConnectDelaySec: v })}
            />
            <DelaySliderRow
              label="Auto Map Veto delay (cancelable)"
              valueSec={settings.autoVetoMapDelaySec}
              min={1}
              max={20}
              onChange={(v) => onChange({ ...settings, autoVetoMapDelaySec: v })}
            />
            <DelaySliderRow
              label="Auto Server Veto delay (cancelable)"
              valueSec={settings.autoVetoServerDelaySec}
              min={1}
              max={20}
              onChange={(v) => onChange({ ...settings, autoVetoServerDelaySec: v })}
            />

            <div className="wp-section-title">Veto Priority</div>
            <PriorityList
              title="CS2 Map Priority"
              items={settings.autoVetoMapPriority}
              formatLabel={(k) => CS2_MAP_LABELS[k] ?? k}
              onMove={(idx, dir) =>
                onChange({
                  ...settings,
                  autoVetoMapPriority: reorderList(settings.autoVetoMapPriority, idx, dir),
                })
              }
            />

            <PriorityList
              title="Server Priority"
              items={settings.autoVetoServerPriority}
              formatLabel={(s) => s}
              onMove={(idx, dir) =>
                onChange({
                  ...settings,
                  autoVetoServerPriority: reorderList(settings.autoVetoServerPriority, idx, dir),
                })
              }
            />
          </>
        )}
      </div>

      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          padding: '10px 16px',
          borderTop: `1px solid ${WIDEPEEK_THEME.borderSubtle}`,
          background: WIDEPEEK_THEME.surfaceElevated,
          fontSize: 11,
          color: WIDEPEEK_THEME.textMuted,
        }}
      >
        <span>v{version} · Zero telemetry</span>
        <a
          href={feedbackUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="wp-feedback-link"
          style={{
            color: WIDEPEEK_THEME.textSecondary,
            textDecoration: 'none',
            fontWeight: 600,
            padding: '4px 9px',
            borderRadius: 5,
            border: `1px solid ${WIDEPEEK_THEME.borderStrong}`,
            background: 'rgba(255,255,255,0.03)',
          }}
        >
          Send Feedback
        </a>
      </div>
    </div>
  );
}
