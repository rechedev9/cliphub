export interface AppTourState {
  readonly open: boolean;
  readonly chapter: number;
}

const INITIAL: AppTourState = { open: false, chapter: 0 };

let current: AppTourState = INITIAL;
const listeners = new Set<() => void>();

function set(next: AppTourState): void {
  if (next.open === current.open && next.chapter === current.chapter) return;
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

export function resetAppTour(): void {
  current = INITIAL;
}
