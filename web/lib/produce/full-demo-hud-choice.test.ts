import test from 'node:test';
import assert from 'node:assert/strict';
import { CUSTOM_HUD_THEMES } from '../custom-hud.ts';
import type { FullDemoOptions } from '../full-demo-plan.ts';
import { FEATURED_HUDS, featuredHudLooks, hudLookOf, ownHudLook, withHudTheme, withNativeHud } from './full-demo-hud-choice.ts';

const base = {
  capture: { hud_profile: 'broadcast-clean-v2' },
  overlays: { hud_theme: 'arena', team_names: { ct_start: 'Uno' }, hud_options: { compact_header: true } },
} as unknown as FullDemoOptions;

test('every featured HUD is in the catalog', () => {
  for (const id of FEATURED_HUDS) assert.ok(CUSTOM_HUD_THEMES.some((theme) => theme.id === id), id);
});

test('a design outside the featured ones takes the last thumbnail and stays while another is tried', () => {
  const own = ownHudLook(null, { theme: 'mono' });
  assert.deepEqual(featuredHudLooks(own).map((look) => look.theme), [...FEATURED_HUDS.slice(0, 3), 'mono']);
  assert.deepEqual(ownHudLook(own, { theme: 'arena' }), own);
  assert.equal(ownHudLook(own, { theme: FEATURED_HUDS[3] ?? null }), null);
});

test('going to the CS2 HUD and back from a thumbnail keeps the team names and composition', () => {
  const native = withNativeHud(base);
  assert.equal(hudLookOf(native.options).theme, null);
  assert.equal(native.options.overlays.team_names, undefined);
  const back = withHudTheme({ options: native.options, look: { theme: 'prism' }, aside: native.aside, radarAvailable: true });
  assert.equal(back.overlays.hud_theme, 'prism');
  assert.deepEqual(back.overlays.team_names, base.overlays.team_names);
  assert.deepEqual(back.overlays.hud_options, base.overlays.hud_options);
  assert.equal(back.capture.cliphub_radar, undefined);
});

test('a thumbnail turns the radar on when it enters a tournament design on a calibrated map', () => {
  const next = withHudTheme({ options: base, look: { theme: 'tournament' }, aside: {}, radarAvailable: true });
  assert.equal(next.capture.cliphub_radar, true);
});
