import type { LibraryDemo } from '../api/library.ts';
import { TACTICAL_STATES, type TacticalState } from '../api/tactical.ts';

export const SHELL_MONITOR_POLL_MS = {
  fastMs: 1500,
  idleMs: 10_000,
  afterChangeFastMs: 30_000,
  changeRefreshGapMs: 5000,
} as const;

export const LIBRARY_POLL_MS = {
  fastMs: 3000,
  idleMs: 30_000,
} as const;

export const MATCH_VIDEOS_POLL_MS = 3000;

export const PENDING_DEMO_POLL_MS = {
  fastMs: 3000,
  idleMs: 15_000,
} as const;

export const PRO_MATCHES_POLL_MS = {
  refreshMs: 10 * 60_000,
  retryMs: 15_000,
  refreshGapMs: 60_000,
} as const;

export const TACTICAL_POLL_MS = {
  fastMs: 1200,
  idleMs: 15_000,
} as const;

export const CLIPMIND_SYNC_POLL_MS = 2000;

export function resolveShellMonitorInterval(options: {
  readonly windowActive: boolean;
  readonly allRejected: boolean;
  readonly hasJobs: boolean;
  readonly now: number;
  readonly fastUntil: number;
}): number | false {
  if (!options.windowActive) return false;
  if (options.allRejected || options.hasJobs || options.now < options.fastUntil) {
    return SHELL_MONITOR_POLL_MS.fastMs;
  }
  return SHELL_MONITOR_POLL_MS.idleMs;
}

export function resolveLibraryPollInterval(options: {
  readonly windowActive: boolean;
  readonly hasPending: boolean;
}): number | false {
  if (!options.windowActive) return false;
  return options.hasPending ? LIBRARY_POLL_MS.fastMs : LIBRARY_POLL_MS.idleMs;
}

export function resolveMatchVideosPollInterval(options: {
  readonly windowActive: boolean;
  readonly working: boolean;
}): number | false {
  if (!options.windowActive || !options.working) return false;
  return MATCH_VIDEOS_POLL_MS;
}

export function resolvePendingDemoPollInterval(options: {
  readonly windowActive: boolean;
  readonly demo: Pick<LibraryDemo, 'state' | 'match_id'> | undefined;
}): number | false {
  if (!options.windowActive || !options.demo || options.demo.match_id !== undefined) return false;
  return options.demo.state === 'queued' || options.demo.state === 'parsing'
    ? PENDING_DEMO_POLL_MS.fastMs
    : PENDING_DEMO_POLL_MS.idleMs;
}

export function resolveProMatchesPollInterval(options: {
  readonly windowActive: boolean;
  readonly hasError: boolean;
}): number | false {
  if (!options.windowActive) return false;
  return options.hasError ? PRO_MATCHES_POLL_MS.retryMs : PRO_MATCHES_POLL_MS.refreshMs;
}

export function isTacticalSettled(state: TacticalState | undefined): boolean {
  return state === TACTICAL_STATES.ready || state === TACTICAL_STATES.failed;
}

export function resolveTacticalPollInterval(options: {
  readonly windowActive: boolean;
  readonly state: TacticalState | undefined;
}): number | false {
  if (!options.windowActive || isTacticalSettled(options.state)) return false;
  if (options.state === TACTICAL_STATES.queued || options.state === TACTICAL_STATES.running) {
    return TACTICAL_POLL_MS.fastMs;
  }
  return TACTICAL_POLL_MS.idleMs;
}

export function resolveClipMindAccountPollInterval(options: {
  readonly syncing: boolean;
}): number | false {
  return options.syncing ? CLIPMIND_SYNC_POLL_MS : false;
}
