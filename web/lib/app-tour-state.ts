/**
 * Open/seen state for the Studio tour layer.
 *
 * The tour lives in the app layout, its "Guía" trigger in the command strip,
 * so the two meet through this module rather than through React context. The
 * telemetry notice reports here too: both are first-run dialogs, and the tour
 * must wait until the notice is answered instead of stacking on top of it.
 */

/** `pending` until TelemetryNotice knows whether it will show. */
export type TelemetryNoticeState = 'pending' | 'open' | 'settled';

export interface AppTourState {
  readonly open: boolean;
  /** Chapter index the tour opens on. */
  readonly chapter: number;
  readonly telemetryNotice: TelemetryNoticeState;
}

const INITIAL: AppTourState = { open: false, chapter: 0, telemetryNotice: 'pending' };

let current: AppTourState = INITIAL;
const listeners = new Set<() => void>();

function set(next: AppTourState): void {
  if (
    next.open === current.open &&
    next.chapter === current.chapter &&
    next.telemetryNotice === current.telemetryNotice
  ) {
    return;
  }
  current = next;
  for (const listener of listeners) listener();
}

export function subscribeToAppTour(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function appTourSnapshot(): AppTourState {
  return current;
}

/** SSR snapshot. Constant by construction: the server never opens the tour. */
export function serverAppTourSnapshot(): AppTourState {
  return INITIAL;
}

export function openAppTour(chapter = 0): void {
  set({ ...current, open: true, chapter });
}

export function closeAppTour(): void {
  set({ ...current, open: false });
}

export function setAppTourChapter(chapter: number): void {
  set({ ...current, chapter });
}

export function reportTelemetryNotice(state: TelemetryNoticeState): void {
  set({ ...current, telemetryNotice: state });
}

/** Test seam: back to the first-load state without notifying. */
export function resetAppTour(): void {
  current = INITIAL;
}
