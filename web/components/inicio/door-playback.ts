import type { PortalTarget } from './entry-classifier.ts';

export type DoorAttention = {
  readonly hovered: PortalTarget | null;
  readonly focused: PortalTarget | null;
};

export type DoorMotion = {
  readonly reducedMotion: boolean;
  readonly captureActive: boolean;
  readonly windowActive: boolean;
};

export function doorToPlay(attention: DoorAttention, motion: DoorMotion): PortalTarget | null {
  if (motion.reducedMotion || motion.captureActive || !motion.windowActive) return null;
  return attention.hovered ?? attention.focused;
}
