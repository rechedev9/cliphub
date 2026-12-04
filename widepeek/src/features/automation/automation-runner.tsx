import React from 'react';
import {
  findActiveVetoOptions,
  findPartyInviteAcceptButton,
  findPartyInviteInviter,
  findReadyUpButton,
  findServerConnectCommand,
  isElementInteractive,
  isInsideWidepeek,
} from '../../dom/selectors.ts';
import { CS2_MAP_LABELS } from '../../faceit/endpoints.ts';
import type { FaceitMatchDetails } from '../../faceit/types.ts';
import type { WidepeekSettings } from '../../storage/settings.ts';
import { mountShadowWidget, type MountedShadowWidget } from '../../ui/shadow-mount.tsx';
import { WIDEPEEK_THEME } from '../../ui/theme.ts';
import { DialogEpisodeTracker } from '../../dom/accept-labels.ts';
import { chooseVetoTarget, isCaptainForMatch } from './auto-veto-logic.ts';

const TOAST_STACK_TOP_PX = 76;
const CANCEL_HOLD_MS = 30_000;

function copyToClipboardSafe(text: string): Promise<boolean> {
  if (navigator.clipboard?.writeText) {
    return navigator.clipboard
      .writeText(text)
      .then(() => true)
      .catch(() => fallbackCopy(text));
  }
  return Promise.resolve(fallbackCopy(text));
}

function fallbackCopy(text: string): boolean {
  const input = document.createElement('textarea');
  input.value = text;
  input.setAttribute('readonly', 'true');
  input.style.position = 'fixed';
  input.style.left = '-9999px';
  document.body.appendChild(input);
  try {
    input.select();
    return document.execCommand('copy');
  } catch {
    return false;
  } finally {
    input.remove();
  }
}

function findConnectWithAntiCheatButton(): HTMLButtonElement | HTMLAnchorElement | null {
  const nodes = document.querySelectorAll<HTMLButtonElement | HTMLAnchorElement>('button, a');
  for (const el of nodes) {
    if (isInsideWidepeek(el) || !isElementInteractive(el)) {
      continue;
    }
    const text = (el.textContent ?? '').trim().toLowerCase();
    const href = el instanceof HTMLAnchorElement ? (el.getAttribute('href') ?? '').toLowerCase() : '';
    if (
      href.startsWith('steam://connect/') ||
      text.includes('connect with anti-cheat') ||
      text.includes('conectar con anti-cheat') ||
      text === 'connect to server'
    ) {
      return el;
    }
  }
  return null;
}

function buildSteamConnectUrl(command: string): string | null {
  const stripped = command.replace(/^connect\s+/i, '').trim();
  const match = /^([a-z0-9.-]+:\d{1,5})(?:\s*;\s*password\s+(\S+))?/i.exec(stripped);
  if (!match) {
    return null;
  }
  const hostPort = match[1];
  const password = match[2];
  return password
    ? `steam://connect/${hostPort}/${encodeURIComponent(password)}`
    : `steam://connect/${hostPort}`;
}

function ToastBanner({
  title,
  detail,
  actionLabel,
  actionTone = 'danger',
  onAction,
  onDismiss,
}: {
  title: string;
  detail: string;
  actionLabel?: string;
  actionTone?: 'danger' | 'accent';
  onAction?: () => void;
  onDismiss?: () => void;
}): React.ReactElement {
  const isAccent = actionTone === 'accent';
  return (
    <div
      style={{
        background: WIDEPEEK_THEME.surfaceElevated,
        border: `1px solid ${WIDEPEEK_THEME.borderStrong}`,
        borderRadius: 8,
        padding: '10px 14px',
        boxShadow: '0 14px 36px rgba(0, 0, 0, 0.65)',
        display: 'flex',
        alignItems: 'center',
        gap: 12,
        minWidth: 260,
        maxWidth: 380,
        pointerEvents: 'auto',
      }}
    >
      <div style={{ display: 'flex', flexDirection: 'column', gap: 2, flex: 1 }}>
        <span style={{ fontSize: 12, fontWeight: 700, color: WIDEPEEK_THEME.textPrimary }}>{title}</span>
        <span style={{ fontSize: 11, color: WIDEPEEK_THEME.textSecondary, fontFamily: WIDEPEEK_THEME.monoFamily }}>
          {detail}
        </span>
      </div>
      {actionLabel && onAction && (
        <button
          type="button"
          onClick={onAction}
          style={{
            border: `1px solid ${isAccent ? WIDEPEEK_THEME.accentBorder : WIDEPEEK_THEME.negative}`,
            background: isAccent ? WIDEPEEK_THEME.accentSoft : WIDEPEEK_THEME.negativeSoft,
            color: isAccent ? WIDEPEEK_THEME.accent : WIDEPEEK_THEME.negative,
            fontSize: 11,
            fontWeight: 700,
            padding: '5px 10px',
            borderRadius: 6,
            cursor: 'pointer',
          }}
        >
          {actionLabel}
        </button>
      )}
      {onDismiss && (
        <button
          type="button"
          aria-label="Dismiss"
          title="Dismiss"
          onClick={onDismiss}
          style={{
            border: 'none',
            background: 'transparent',
            color: WIDEPEEK_THEME.textSecondary,
            fontSize: 16,
            lineHeight: 1,
            padding: '2px 4px',
            cursor: 'pointer',
          }}
        >
          ×
        </button>
      )}
    </div>
  );
}

interface PendingAction {
  kind: 'ready' | 'party' | 'veto' | 'connect';
  key: string;
  timer: number;
}

interface ToastEntry {
  title: string;
  detail: string;
  actionLabel?: string;
  actionTone?: 'danger' | 'accent';
  onAction?: () => void;
}

export class AutomationRunner {
  private copiedCommands = new Set<string>();
  private completedKeys = new Set<string>();
  private cancelledKeys = new Set<string>();
  private readonly pendingByKind = new Map<PendingAction['kind'], PendingAction>();
  private readonly activeToasts = new Map<string, ToastEntry>();
  private readonly noticeTimers = new Map<string, number>();
  private readonly readyEpisodes = new DialogEpisodeTracker('ready');
  private readonly partyEpisodes = new DialogEpisodeTracker('party');
  private toastWidget: MountedShadowWidget | null = null;

  private renderToastStack(): void {
    if (this.activeToasts.size === 0) {
      this.toastWidget?.unmount();
      this.toastWidget = null;
      return;
    }
    const entries = Array.from(this.activeToasts.entries());
    const stackNode = (
      <div
        style={{
          position: 'fixed',
          top: TOAST_STACK_TOP_PX,
          left: 0,
          right: 0,
          zIndex: 2147483001,
          display: 'flex',
          flexDirection: 'column',
          gap: 8,
          alignItems: 'center',
          pointerEvents: 'none',
        }}
      >
        {entries.map(([toastKey, item]) => (
          <ToastBanner
            key={toastKey}
            title={item.title}
            detail={item.detail}
            actionLabel={item.actionLabel}
            actionTone={item.actionTone}
            onAction={item.onAction}
            onDismiss={toastKey.startsWith('pending:') ? undefined : () => this.dismissToast(toastKey)}
          />
        ))}
      </div>
    );
    if (this.toastWidget && document.contains(this.toastWidget.host)) {
      this.toastWidget.update(stackNode);
      return;
    }
    this.toastWidget?.unmount();
    this.toastWidget = mountShadowWidget(
      'widepeek-automation-toast',
      document.body,
      'fixed',
      stackNode,
    );
  }

  private dismissToast(toastKey: string): void {
    const existingTimer = this.noticeTimers.get(toastKey);
    if (existingTimer !== undefined) {
      window.clearTimeout(existingTimer);
      this.noticeTimers.delete(toastKey);
    }
    if (this.activeToasts.delete(toastKey)) {
      this.renderToastStack();
    }
  }

  showToast(title: string, detail: string, durationMs = 3200, toastKey = 'notice'): void {
    this.showTimedToast(toastKey, { title, detail }, durationMs);
  }

  private showTimedToast(toastKey: string, entry: ToastEntry, durationMs: number): void {
    const existingTimer = this.noticeTimers.get(toastKey);
    if (existingTimer !== undefined) {
      window.clearTimeout(existingTimer);
    }
    this.activeToasts.set(toastKey, entry);
    this.renderToastStack();
    const timer = window.setTimeout(() => {
      this.noticeTimers.delete(toastKey);
      this.activeToasts.delete(toastKey);
      this.renderToastStack();
    }, durationMs);
    this.noticeTimers.set(toastKey, timer);
  }

  private cancelPendingKind(kind: PendingAction['kind'], markCancelled = false): void {
    const existing = this.pendingByKind.get(kind);
    if (!existing) {
      return;
    }
    window.clearTimeout(existing.timer);
    if (markCancelled) {
      this.cancelledKeys.add(existing.key);
    }
    this.pendingByKind.delete(kind);
    this.activeToasts.delete(`pending:${kind}`);
    this.renderToastStack();
  }

  private cancelByUser(kind: PendingAction['kind']): void {
    this.cancelPendingKind(kind, true);
    if (kind === 'ready') {
      this.readyEpisodes.hold(Date.now() + CANCEL_HOLD_MS);
    } else if (kind === 'party') {
      this.partyEpisodes.hold(Date.now() + CANCEL_HOLD_MS);
    }
  }

  private scheduleCancelable(
    kind: PendingAction['kind'],
    key: string,
    delayMs: number,
    title: string,
    detail: string,
    execute: () => boolean,
  ): void {
    if (this.completedKeys.has(key) || this.cancelledKeys.has(key)) {
      return;
    }
    if (this.pendingByKind.get(kind)?.key === key) {
      return;
    }
    this.cancelPendingKind(kind, false);

    this.activeToasts.set(`pending:${kind}`, {
      title,
      detail,
      actionLabel: 'Cancel',
      actionTone: 'danger',
      onAction: () => this.cancelByUser(kind),
    });
    this.renderToastStack();

    const timer = window.setTimeout(() => {
      this.pendingByKind.delete(kind);
      this.activeToasts.delete(`pending:${kind}`);
      this.renderToastStack();
      if (execute()) {
        this.completedKeys.add(key);
      }
    }, delayMs);

    this.pendingByKind.set(kind, { kind, key, timer });
  }

  runGlobalChecks(settings: WidepeekSettings): void {
    if (settings.features.autoReadyUp) {
      const key = this.readyEpisodes.observe(findReadyUpButton() !== null, Date.now());
      if (key !== null) {
        const delayMs = settings.autoReadyDelaySec * 1000;
        this.scheduleCancelable(
          'ready',
          key,
          delayMs,
          `Auto Ready-Up (${settings.autoReadyDelaySec}s)`,
          'Accepting match found dialog...',
          () => {
            const liveBtn = findReadyUpButton();
            if (liveBtn && document.contains(liveBtn) && isElementInteractive(liveBtn)) {
              liveBtn.click();
              this.showToast('Auto Ready-Up', 'Match accepted', 3200, 'notice:ready');
              return true;
            }
            return false;
          },
        );
      }
    } else {
      this.readyEpisodes.end();
      this.cancelPendingKind('ready', false);
    }

    if (settings.features.autoAcceptPartyInvites) {
      const inviteBtn = findPartyInviteAcceptButton();
      const episode = this.partyEpisodes.observe(inviteBtn !== null, Date.now());
      if (episode !== null && inviteBtn !== null) {
        const key = `${episode}:${findPartyInviteInviter(inviteBtn)}`;
        const delayMs = settings.autoPartyDelaySec * 1000;
        this.scheduleCancelable(
          'party',
          key,
          delayMs,
          `Auto-Accept Party (${settings.autoPartyDelaySec}s)`,
          'Accepting incoming party invite...',
          () => {
            const liveBtn = findPartyInviteAcceptButton();
            if (liveBtn && document.contains(liveBtn) && isElementInteractive(liveBtn)) {
              liveBtn.click();
              this.showToast('Auto-Accept Party', 'Party invite accepted', 3200, 'notice:party');
              return true;
            }
            return false;
          },
        );
      }
    } else {
      this.partyEpisodes.end();
      this.cancelPendingKind('party', false);
    }
  }

  runMatchroomChecks(
    settings: WidepeekSettings,
    match: FaceitMatchDetails,
    currentUserId: string | null,
  ): void {
    if (match.game !== 'cs2') {
      this.cancelMatchroomTimers();
      return;
    }

    const status = (match.status || match.state || '').toUpperCase();
    if (status === 'FINISHED' || status === 'CANCELLED' || status === 'ABORTED') {
      this.cancelMatchroomTimers();
      return;
    }

    const cmd = findServerConnectCommand();
    if (settings.features.autoCopyServerData && cmd) {
      const copyKey = `${match.id}:${cmd}`;
      if (!this.copiedCommands.has(copyKey)) {
        this.copiedCommands.add(copyKey);
        void copyToClipboardSafe(cmd).then((ok) => {
          if (ok) {
            this.dismissToast('notice:copy-failed');
            this.showToast('Server IP Copied', cmd, 4500, 'notice:copy');
          } else {
            this.activeToasts.set('notice:copy-failed', {
              title: 'Server Ready',
              detail: cmd,
              actionLabel: 'Copy IP',
              actionTone: 'accent',
              onAction: () => {
                void copyToClipboardSafe(cmd).then((retriedOk) => {
                  if (retriedOk) {
                    this.dismissToast('notice:copy-failed');
                    this.showToast('Server IP Copied', cmd, 3000, 'notice:copy');
                  } else {
                    this.showToast('Copy Failed', 'Clipboard permission blocked', 3200, 'notice:copy-error');
                  }
                });
              },
            });
            this.renderToastStack();
          }
        });
      }
    }

    if (settings.features.autoConnectServer) {
      const connectBtn = findConnectWithAntiCheatButton();
      if (connectBtn || cmd) {
        const connectKey = `connect:${match.id}`;
        const delayMs = settings.autoConnectDelaySec * 1000;
        this.scheduleCancelable(
          'connect',
          connectKey,
          delayMs,
          `Auto-Connect (${settings.autoConnectDelaySec}s)`,
          cmd ?? 'Launching CS2 with FACEIT Anti-Cheat...',
          () => {
            const liveConnectBtn = findConnectWithAntiCheatButton();
            if (liveConnectBtn && document.contains(liveConnectBtn) && isElementInteractive(liveConnectBtn)) {
              liveConnectBtn.click();
              this.showToast('Auto-Connect', 'Connecting to CS2 server', 3200, 'notice:connect');
              return true;
            }
            const liveCmd = findServerConnectCommand() ?? cmd;
            if (liveCmd) {
              const steamUrl = buildSteamConnectUrl(liveCmd);
              if (steamUrl) {
                window.location.href = steamUrl;
                this.showToast('Auto-Connect', 'Connecting to CS2 server', 3200, 'notice:connect');
                return true;
              }
            }
            return false;
          },
        );
      }
    } else {
      this.cancelPendingKind('connect', false);
    }

    const canAutoVetoMaps = settings.features.autoVetoMaps;
    const canAutoVetoServers = settings.features.autoVetoServers;
    if ((!canAutoVetoMaps && !canAutoVetoServers) || status !== 'VOTING') {
      this.cancelPendingKind('veto', false);
      return;
    }

    if (!isCaptainForMatch(currentUserId, match.teams.faction1.leader, match.teams.faction2.leader)) {
      return;
    }

    const options = findActiveVetoOptions();
    if (options.length === 0) {
      return;
    }

    const firstActionText = (options[0].button.textContent ?? '').trim().toLowerCase();
    const isPickAction = /\b(pick|elegir|seleccionar|choose|select)\b/i.test(firstActionText);
    const mode = isPickAction ? 'pick' : 'ban';
    const mapPriorityTokens = new Set(
      settings.autoVetoMapPriority.map((m) => m.trim().toLowerCase().replace(/^de_/, '')),
    );
    const isMapVeto = options.some((opt) => {
      const stripped = opt.normalizedKey.replace(/^de_/, '').replace(/\s+/g, '');
      return (
        opt.normalizedKey.startsWith('de_') ||
        opt.normalizedKey.startsWith('cs_') ||
        mapPriorityTokens.has(stripped) ||
        /mirage|inferno|nuke|ancient|anubis|dust2|train|cache|overpass|vertigo|thera|mills/i.test(opt.label)
      );
    });

    if (isMapVeto && !canAutoVetoMaps) {
      return;
    }
    if (!isMapVeto && !canAutoVetoServers) {
      return;
    }

    const priority = isMapVeto ? settings.autoVetoMapPriority : settings.autoVetoServerPriority;
    const target = chooseVetoTarget(
      options.map((opt) => ({ key: opt.normalizedKey, label: opt.label })),
      priority,
      mode,
    );
    if (!target) {
      return;
    }

    const chosenOption = options.find((opt) => opt.normalizedKey === target.key);
    if (!chosenOption || !isElementInteractive(chosenOption.button)) {
      return;
    }

    const delaySec = isMapVeto ? settings.autoVetoMapDelaySec : settings.autoVetoServerDelaySec;
    const roundKey = `veto:${match.id}:${options.map((o) => o.normalizedKey).sort().join(',')}`;
    const verb = mode === 'pick' ? 'Auto-picking' : 'Auto-banning';
    const displayLabel = CS2_MAP_LABELS[chosenOption.normalizedKey] ?? chosenOption.label;

    this.scheduleCancelable(
      'veto',
      roundKey,
      delaySec * 1000,
      `Widepeek Auto-Veto (${delaySec}s)`,
      `${verb} ${displayLabel}...`,
      () => {
        const liveOptions = findActiveVetoOptions();
        if (liveOptions.length !== options.length) {
          return false;
        }
        const liveOption = liveOptions.find((opt) => opt.normalizedKey === target.key);
        if (liveOption && document.contains(liveOption.button) && isElementInteractive(liveOption.button)) {
          liveOption.button.click();
          this.showToast(
            'Widepeek Auto-Veto',
            `${mode === 'pick' ? 'Picked' : 'Banned'} ${displayLabel}`,
            3200,
            'notice:veto',
          );
          return true;
        }
        return false;
      },
    );
  }

  cancelMatchroomTimers(): void {
    this.cancelPendingKind('veto', false);
    this.cancelPendingKind('connect', false);
    this.dismissToast('notice:copy-failed');
  }

  destroy(): void {
    this.readyEpisodes.end();
    this.partyEpisodes.end();
    for (const kind of [...this.pendingByKind.keys()]) {
      this.cancelPendingKind(kind, false);
    }
    for (const timer of this.noticeTimers.values()) {
      window.clearTimeout(timer);
    }
    this.noticeTimers.clear();
    this.activeToasts.clear();
    this.renderToastStack();
  }
}
