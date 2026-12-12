// Generated with the previews by `go run ./cmd/zv-hud-designs`.
import catalog from '../public/hud/catalog.json' with { type: 'json' };

export const CUSTOM_HUD_CAPTURE_PROFILE = 'broadcast-clean-v2';
export const CUSTOM_HUD_LEGACY_CAPTURE_PROFILE = 'broadcast-clean';
/** Mirrors recapplan.NativeHUDProfile: the player's own CS2 HUD, no spectator panels. */
export const NATIVE_HUD_CAPTURE_PROFILE = 'native-clean-spectator';

export function isCustomHudCaptureProfile(profile: string): boolean {
  return profile === CUSTOM_HUD_CAPTURE_PROFILE || profile === CUSTOM_HUD_LEGACY_CAPTURE_PROFILE;
}
export const CUSTOM_HUD_THEMES = catalog;
export type CustomHudTheme = (typeof catalog)[number];

export function isCustomHudTheme(value: unknown): value is string {
  return typeof value === 'string' && catalog.some((theme) => theme.id === value);
}

export function customHudTheme(id: string | undefined): CustomHudTheme | undefined {
  return catalog.find((theme) => theme.id === id);
}

/** The vertical HUD's design: the chosen one, else the catalog's first, as customhud.VerticalTheme. */
export function verticalHudTheme(id: string | undefined): CustomHudTheme {
  return customHudTheme(id) ?? catalog[0];
}

export function radarForHudSelection({
  current, next, enabled, restored, available,
}: { current?: string; next: string; enabled?: boolean; restored?: boolean; available: boolean }): boolean {
  const enteringTournament = customHudTheme(next)?.layout === 'tournament' && customHudTheme(current)?.layout !== 'tournament';
  return restored ?? (enabled === true || (available && enteringTournament));
}

export function hudPortraitBox(theme: CustomHudTheme | undefined): { x: number; y: number; width: number; height: number } | null {
  if (!theme || !('portrait' in theme) || !theme.portrait) return null;
  if (theme.layout !== 'tournament') return { x: 654, y: 898, width: 116, height: 116 };
  return { x: 564, y: 968, width: 84, height: 84 };
}

export function hudTakesPortrait(id: string | undefined): boolean {
  return hudPortraitBox(customHudTheme(id)) !== null;
}

export function customHudLabel(id: string | undefined): string {
  return customHudTheme(id)?.name ?? 'Original de CS2';
}
