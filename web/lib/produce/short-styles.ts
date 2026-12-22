import type { Preset } from '../api/types.ts';
import { isParallax } from './short-draft.ts';

const FEATURED_STYLES = ['viral-60-clean', 'viral-aggressive-60', 'redline-cinema', 'phonk-edit'];

export function styleChoices(presets: readonly Preset[]): Preset[] {
  return presets.filter((preset) => !isParallax(preset.name) || preset.name === 'parallax');
}

export function featuredStyles(presets: readonly Preset[], picked: string | null): Preset[] {
  const named = FEATURED_STYLES.flatMap((name) => presets.find((preset) => preset.name === name) ?? []);
  const others = styleChoices(presets).filter((preset) => !named.includes(preset));
  const base = [...named, ...others].slice(0, FEATURED_STYLES.length);
  const own = presets.find((preset) => preset.name === picked);
  if (!own || base.includes(own)) return base;
  return [...base.slice(0, FEATURED_STYLES.length - 1), own];
}
