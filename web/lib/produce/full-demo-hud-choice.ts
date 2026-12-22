import {
  CUSTOM_HUD_CAPTURE_PROFILE,
  NATIVE_HUD_CAPTURE_PROFILE,
  customHudTheme,
  hudTakesPortrait,
  radarForHudSelection,
} from '../custom-hud.ts';
import type { FullDemoAssetRef, FullDemoOptions } from '../full-demo-plan.ts';
import { sameHudStyle, type HudOptions, type HudStyle, type HudTeamNames } from '../hud-themes.ts';

export type HudAside = {
  theme?: string | undefined;
  portrait?: FullDemoAssetRef | null | undefined;
  style?: HudStyle | undefined;
  look?: HudOptions | undefined;
  names?: HudTeamNames | undefined;
  radar?: boolean | undefined;
};

export type HudLook = {
  theme: string | null;
  style?: HudStyle | undefined;
  portrait?: FullDemoAssetRef | null | undefined;
};

export const FEATURED_HUDS: readonly string[] = ['arena', 'prism', 'glacier', 'tournament'];

export function hudLookOf(options: FullDemoOptions): HudLook {
  const { hud_theme: theme, hud_custom: style, hud_portrait: portrait } = options.overlays;
  return { theme: customHudTheme(theme)?.id ?? null, style, portrait };
}

export function sameHudLook(a: HudLook, b: HudLook): boolean {
  if (a.theme !== b.theme) return false;
  return (a.style === undefined && b.style === undefined) || sameHudStyle(a.style, b.style);
}

export function isFeaturedHud(look: HudLook): boolean {
  return look.theme !== null && look.style === undefined && FEATURED_HUDS.includes(look.theme);
}

export function ownHudLook(own: HudLook | null, current: HudLook): HudLook | null {
  if (isFeaturedHud(current)) return current.theme === FEATURED_HUDS.at(-1) ? null : own;
  return own !== null && sameHudLook(own, current) && own.portrait?.id === current.portrait?.id ? own : current;
}

export function featuredHudLooks(own: HudLook | null): readonly HudLook[] {
  const featured = FEATURED_HUDS.map((theme): HudLook => ({ theme }));
  return own === null ? featured : [...featured.slice(0, -1), own];
}

export function withHudTheme({
  options,
  look,
  aside,
  radarAvailable,
}: {
  options: FullDemoOptions;
  look: HudLook & { theme: string };
  aside: HudAside;
  radarAvailable: boolean;
}): FullDemoOptions {
  const { hud_portrait: _portrait, hud_custom: _custom, ...overlays } = options.overlays;
  const current = customHudTheme(options.overlays.hud_theme)?.id;
  const back = current === undefined ? aside : {};
  const radar = radarForHudSelection({
    current,
    next: look.theme,
    available: radarAvailable,
    enabled: options.capture.cliphub_radar ?? back.radar,
    ...(back.theme === look.theme && back.radar !== undefined ? { restored: back.radar } : {}),
  });
  const { cliphub_radar: _radar, ...capture } = options.capture;
  return {
    ...options,
    capture: { ...capture, hud_profile: CUSTOM_HUD_CAPTURE_PROFILE, ...(radar ? { cliphub_radar: true } : {}) },
    overlays: {
      ...overlays,
      ...(back.look ? { hud_options: back.look } : {}),
      ...(back.names ? { team_names: back.names } : {}),
      hud_theme: look.theme,
      ...(hudTakesPortrait(look.theme) && look.portrait ? { hud_portrait: look.portrait } : {}),
      ...(look.style ? { hud_custom: look.style } : {}),
    },
  };
}

export function withNativeHud(options: FullDemoOptions): { options: FullDemoOptions; aside: HudAside } {
  const {
    hud_theme: theme,
    hud_portrait: portrait,
    hud_custom: style,
    hud_options: look,
    team_names: names,
    ...overlays
  } = options.overlays;
  const { cliphub_radar: radar, ...capture } = options.capture;
  return {
    options: { ...options, capture: { ...capture, hud_profile: NATIVE_HUD_CAPTURE_PROFILE }, overlays },
    aside: { theme: customHudTheme(theme)?.id, portrait, style, look, names, radar: radar === true },
  };
}
