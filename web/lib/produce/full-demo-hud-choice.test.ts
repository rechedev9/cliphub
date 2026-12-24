import test from 'node:test';
import assert from 'node:assert/strict';
import { CUSTOM_HUD_THEMES } from '../custom-hud.ts';
import type { FullDemoOptions } from '../full-demo-plan.ts';
import { hudLookOf, hudLooks, ownHudLook, withHudTheme, withNativeHud } from './full-demo-hud-choice.ts';

const base = {
  capture: { hud_profile: 'broadcast-clean-v2' },
  overlays: { hud_theme: 'arena', team_names: { ct_start: 'Uno' }, hud_options: { compact_header: true } },
} as unknown as FullDemoOptions;

test('every catalog design is a thumbnail', () => {
  assert.deepEqual(hudLooks(null).map((look) => look.theme), CUSTOM_HUD_THEMES.map((theme) => theme.id));
});

test('an own look adds a thumbnail and stays while a catalog design is tried', () => {
  const own = ownHudLook(null, { theme: null });
  assert.equal(hudLooks(own).length, CUSTOM_HUD_THEMES.length + 1);
  assert.deepEqual(ownHudLook(own, { theme: 'arena' }), own);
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
