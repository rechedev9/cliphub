import React from 'react';
import {
  findActiveVetoOptions,
  findPartyInviteAcceptButton,
  findReadyUpButton,
  findServerConnectCommand,
} from '../../dom/selectors.ts';
import { CS2_MAP_LABELS } from '../../faceit/endpoints.ts';
import type { FaceitMatchDetails } from '../../faceit/types.ts';
import type { WidepeekSettings } from '../../storage/settings.ts';
import { mountShadowWidget, type MountedShadowWidget } from '../../ui/shadow-mount.tsx';
import { WIDEPEEK_THEME } from '../../ui/theme.ts';
import { chooseVetoTarget, isCaptainForMatch } from './auto-veto-logic.ts';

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
  input.select();
  const ok = document.execCommand('copy');
  input.remove();
  return ok;
}

function findConnectWithAntiCheatButton(): HTMLButtonElement | HTMLAnchorElement | null {
  const nodes = document.querySelectorAll<HTMLButtonElement | HTMLAnchorElement>('button, a');
  for (const el of nodes) {
    const text = (el.textContent ?? '').trim().toLowerCase();
    const href = el instanceof HTMLAnchorElement ? (el.getAttribute('href') ?? '').toLowerCase() : '';
    const disabled = el instanceof HTMLButtonElement && el.disabled;
    if (disabled) {
      continue;
    }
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

function ToastBanner({
  title,
  detail,
  actionLabel,
  actionTone = 'danger',
  onAction,
}: {
  title: string;
  detail: string;
  actionLabel?: string;
  actionTone?: 'danger' | 'accent';
  onAction?: () => void;
}): React.ReactElement {
  const isAccent = actionTone === 'accent';
  return (
    <div
      style={{
        position: 'fixed',
        bottom: 20,
        right: 20,
        zIndex: 2147483001,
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
    </div>
  );
}

interface PendingAction {
  kind: 'ready' | 'party' | 'veto' | 'connect';
  key: string;
  timer: number;
}

export class AutomationRunner {
  private copiedCommands = new Set<string>();
  private completedKeys = new Set<string>();
  private cancelledKeys = new Set<string>();
  private readonly pendingByKind = new Map<PendingAction['kind'], PendingAction>();
  private toastWidget: MountedShadowWidget | null = null;
  private toastDismissTimer: number | null = null;

  showToast(title: string, detail: string, durationMs = 3200): void {
    this.clearToast();
    this.toastWidget = mountShadowWidget(
      'widepeek-automation-toast',
      document.body,
      'fixed',
      <ToastBanner title={title} detail={detail} />,
    );
    this.toastDismissTimer = window.setTimeout(() => {
      this.clearToast();
    }, durationMs);
  }

  private clearToast(): void {
    if (this.toastDismissTimer !== null) {
      window.clearTimeout(this.toastDismissTimer);
      this.toastDismissTimer = null;
    }
    this.toastWidget?.unmount();
    this.toastWidget = null;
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
    if (this.pendingByKind.size === 0) {
      this.clearToast();
    }
  }

  private scheduleCancelable(
    kind: PendingAction['kind'],
    key: string,
    delayMs: number,
    title: string,
    detail: string,
    execute: () => void,
  ): void {
    if (this.completedKeys.has(key) || this.cancelledKeys.has(key)) {
      return;
    }
    if (this.pendingByKind.get(kind)?.key === key) {
      return;
    }
    this.cancelPendingKind(kind, false);
    this.clearToast();

    this.toastWidget = mountShadowWidget(
      'widepeek-automation-toast',
      document.body,
      'fixed',
      <ToastBanner
        title={title}
        detail={detail}
        actionLabel="Cancel"
        onAction={() => this.cancelPendingKind(kind, true)}
      />,
    );

    const timer = window.setTimeout(() => {
      this.pendingByKind.delete(kind);
      this.completedKeys.add(key);
      if (this.pendingByKind.size === 0) {
        this.clearToast();
      }
      execute();
    }, delayMs);

    this.pendingByKind.set(kind, { kind, key, timer });
  }

  runGlobalChecks(settings: WidepeekSettings): void {
    if (settings.features.autoReadyUp) {
      const readyBtn = findReadyUpButton();
      if (readyBtn) {
        const key = `ready:${readyBtn.textContent?.trim() ?? 'accept'}:${Math.floor(Date.now() / 15_000)}`;
        const delayMs = settings.autoReadyDelaySec * 1000;
        this.scheduleCancelable(
          'ready',
          key,
          delayMs,
          `Auto Ready-Up (${settings.autoReadyDelaySec}s)`,
          'Accepting match found dialog...',
          () => {
            if (document.contains(readyBtn) && !readyBtn.disabled) {
              readyBtn.click();
              this.showToast('Auto Ready-Up', 'Match accepted');
            }
          },
        );
      }
    } else {
      this.cancelPendingKind('ready', false);
    }

    if (settings.features.autoAcceptPartyInvites) {
      const acceptBtn = findPartyInviteAcceptButton();
      if (acceptBtn) {
        const key = `party:${Math.floor(Date.now() / 15_000)}`;
        const delayMs = settings.autoPartyDelaySec * 1000;
        this.scheduleCancelable(
          'party',
          key,
          delayMs,
          `Auto-Accept Party (${settings.autoPartyDelaySec}s)`,
          'Accepting incoming party invite...',
          () => {
            if (document.contains(acceptBtn) && !acceptBtn.disabled) {
              acceptBtn.click();
              this.showToast('Auto-Accept Party', 'Party invite accepted');
            }
          },
        );
      }
    } else {
      this.cancelPendingKind('party', false);
    }
  }

  runMatchroomChecks(
    settings: WidepeekSettings,
    match: FaceitMatchDetails,
    currentUserId: string | null,
  ): void {
    if (match.game !== 'cs2') {
      return;
    }

    const cmd = findServerConnectCommand();
    if (settings.features.autoCopyServerData && cmd) {
      const copyKey = `${match.id}:${cmd}`;
      if (!this.copiedCommands.has(copyKey)) {
        this.copiedCommands.add(copyKey);
        void copyToClipboardSafe(cmd).then((ok) => {
          if (ok) {
            this.showToast('Server IP Copied', cmd, 4500);
          } else {
            this.clearToast();
            this.toastWidget = mountShadowWidget(
              'widepeek-automation-toast',
              document.body,
              'fixed',
              <ToastBanner
                title="Server Ready"
                detail={cmd}
                actionLabel="Copy IP"
                actionTone="accent"
                onAction={() => {
                  void copyToClipboardSafe(cmd).then(() => {
                    this.showToast('Server IP Copied', cmd, 3000);
                  });
                }}
              />,
            );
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
            if (connectBtn && document.contains(connectBtn)) {
              connectBtn.click();
              this.showToast('Auto-Connect', 'Connecting to CS2 server');
            } else if (cmd) {
              const addr = cmd.replace(/^connect\s+/i, '').trim().split(/\s+/)[0];
              if (addr) {
                window.location.href = `steam://connect/${addr}`;
              }
            }
          },
        );
      }
    } else {
      this.cancelPendingKind('connect', false);
    }

    const canAutoVetoMaps = settings.features.autoVetoMaps;
    const canAutoVetoServers = settings.features.autoVetoServers;
    const status = (match.status || match.state || '').toUpperCase();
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
    const mode = firstActionText === 'pick' ? 'pick' : 'ban';
    const isMapVeto = options.some(
      (opt) =>
        opt.normalizedKey.startsWith('de_') ||
        /mirage|inferno|nuke|ancient|anubis|dust2|train|cache|overpass|vertigo/i.test(opt.label),
    );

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
    if (!chosenOption) {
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
        const isDisabled =
          chosenOption.button instanceof HTMLButtonElement && chosenOption.button.disabled;
        if (document.contains(chosenOption.button) && !isDisabled) {
          chosenOption.button.click();
          this.showToast('Widepeek Auto-Veto', `${mode === 'pick' ? 'Picked' : 'Banned'} ${displayLabel}`);
        }
      },
    );
  }

  destroy(): void {
    for (const kind of [...this.pendingByKind.keys()]) {
      this.cancelPendingKind(kind, false);
    }
    this.clearToast();
  }
}
