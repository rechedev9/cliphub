import test from 'node:test';
import assert from 'node:assert/strict';
import type { BrandKit } from '../brand-kit.ts';
import { CUSTOM_HUD_CAPTURE_PROFILE, CUSTOM_HUD_THEMES, NATIVE_HUD_CAPTURE_PROFILE } from '../custom-hud.ts';
import { FULL_DEMO_PROFILE, currentFullDemoOptions, isFullDemoOptions, type FullDemoOptions } from '../full-demo-plan.ts';
import { defaultShortSettings } from './short-draft.ts';
import {
  applyChannelStyleToFullDemo,
  applyChannelStyleToShort,
  fullDemoStyleFromOptions,
  shortOverlaysSummary,
  shortStyleFromSettings,
} from './channel-style.ts';

const PRESETS = [
  { name: 'viral-60-clean', label: 'Kill Feed', description: '', hudMode: 'deathnotices', width: 1080, height: 1920, default: true },
  { name: 'clean-pov-60', label: 'Clean POV', description: '', hudMode: 'clean', width: 1080, height: 1920 },
  { name: 'full-hud-60', label: 'Full HUD', description: '', hudMode: 'gameplay', width: 1080, height: 1920 },
  { name: 'gameplay-pov-60', label: 'Native POV', description: '', hudMode: 'gameplay', width: 1920, height: 1080 },
];

const SONGS = [
  { id: 'phonk-01', title: 'Night Drive', artist: 'Neon', genre: 'Phonk', previewUrl: '/s/1', durationSec: 90 },
];

const FULL_BRAND_KIT: BrandKit = {
  logo: { id: '0b5d1b6e-8a3c-4f0e-9d8a-1c2b3d4e5f60', sha256: 'a'.repeat(64) },
  watermark_corner: 'top-right',
  watermark_opacity: 0.8,
  banner: { id: '1c6e2c7f-9b4d-4a1f-8e9b-2d3c4e5f6071', sha256: 'b'.repeat(64) },
  banner_start_seconds: 1,
  channel_name: 'MiCanal',
};

function baseFullDemoOptions(): FullDemoOptions {
  return currentFullDemoOptions({
    profile_id: FULL_DEMO_PROFILE,
    source_kind: 'faceit',
    capture: {
      hud_profile: CUSTOM_HUD_CAPTURE_PROFILE,
      xray: false,
      camera_policy: 'strict-first-person',
      contract_version: 'full-demo-observer-v1',
      crosshair: { mode: 'observed', code: '', allow_capture_default: false },
    },
    editorial: {
      freeze_seconds: 2,
      keep_freeze_voice: false,
      voice_context_seconds: 0,
      max_freeze_seconds: 2,
      death_tail_seconds: 3,
      round_tail_seconds: 2,
      allow_safe_tail_trim: true,
      manual_ranges: [],
    },
    audio: {
      voice: { enabled: true, gain: 1.1, team_policy: 'same-side-at-packet', normalization: 'bounded-activity-v1', approved_fallback: 'block' },
      game: { gain: 1.0, voice_priority: false },
      music: {
        enabled: false,
        assets: [],
        reference_level: 'track-lufs-minus-16-v1',
        bed_gain_db: -21,
        loop_policy: 'ordered-loop',
        ducking: { enabled: true, game_contribution: 0, attack_ms: 20, release_ms: 800, threshold: 0.025, ratio: 8 },
      },
      loudness: { target_i_lufs: -14, target_tp_dbtp: -1.5, target_lra: 11, policy_version: 'program-aac-v1' },
    },
    overlays: {
      roster: true,
      scoreboard: true,
      theme: 'neon-violet',
      source: 'demo',
      mode: 'generated',
      hud_theme: CUSTOM_HUD_THEMES[0]?.id,
    },
    outputs: { media_profile: 'h264-1080p60-aac48-stereo', cover_policy: 'no-cover', metadata_policy: 'factual-v1' },
    transitions: null,
    bumpers: { intro: { enabled: false, video: null }, outro: { enabled: false, video: null } },
  });
}

test('shortStyleFromSettings and applyChannelStyleToShort preserve look, music, and constraints', () => {
  const base = defaultShortSettings([
    { id: 'seg-1', matchId: 'm1', kind: 'highlight', round: 1, kills: 3, label: 'R1' },
  ]);
  const customized = {
    ...base,
    variant: 'clean-pov-60',
    songId: 'phonk-01',
    songTitle: 'Night Drive',
    musicDecided: true,
    musicVolume: 75,
    gameVolume: 0,
    editConfig: {
      ...base.editConfig,
      killEffect: 'velocity' as const,
      transition: 'whip' as const,
      verticalHud: true,
      verticalHudTheme: CUSTOM_HUD_THEMES[0]?.id,
      radar: true,
      playBadges: true,
      brandWatermark: true,
      brandBanner: true,
      overlayLanguage: 'en' as const,
    },
  };
  const extracted = shortStyleFromSettings(customized);
  const applied = applyChannelStyleToShort({
    current: base,
    style: extracted,
    presets: PRESETS,
    songs: SONGS,
    brandKit: FULL_BRAND_KIT,
  });
  assert.equal(applied.variant, 'clean-pov-60');
  assert.equal(applied.songId, 'phonk-01');
  assert.equal(applied.songTitle, 'Night Drive');
  assert.equal(applied.musicVolume, 75);
  assert.equal(applied.gameVolume, 0);
  assert.equal(applied.editConfig.killEffect, 'velocity');
  assert.equal(applied.editConfig.transition, 'whip');
  assert.equal(applied.editConfig.verticalHud, true);
  assert.equal(applied.editConfig.radar, true);
  assert.equal(applied.editConfig.playBadges, true);
  assert.equal(applied.editConfig.brandWatermark, true);
  assert.equal(applied.editConfig.brandBanner, true);
  assert.equal(applied.editConfig.overlayLanguage, 'en');
  assert.deepEqual(applied.selectedIds, base.selectedIds);
});

test('applyChannelStyleToShort drops incompatible HUD, radar, and missing brand kit assets', () => {
  const base = defaultShortSettings([]);
  const applied = applyChannelStyleToShort({
    current: base,
    style: {
      short: {
        variant: 'full-hud-60',
        intro: false,
        outro: false,
        hook_text: false,
        kill_counter: false,
        centered_killfeed: true,
        vertical_hud: true,
        vertical_hud_theme: CUSTOM_HUD_THEMES[0]?.id,
        radar: true,
        play_badges: false,
        win_probability: false,
        player_labels: false,
        grenade_trails: false,
        stats_card: false,
        victim_replay: false,
        voice_comms: false,
        subtitles: false,
        brand_watermark: true,
        brand_banner: true,
        subscribe_banner: false,
      },
    },
    presets: PRESETS,
    brandKit: { watermark_corner: 'top-right', watermark_opacity: 0.8, banner_start_seconds: 0 },
  });
  assert.equal(applied.variant, 'full-hud-60');
  assert.equal(applied.editConfig.verticalHud, undefined, 'full-hud-60 cannot carry verticalHud');
  assert.equal(applied.editConfig.radar, undefined, 'full-hud-60 cannot carry radar');
  assert.equal(Boolean(applied.editConfig.brandWatermark), false, 'brandWatermark requires a saved logo');
  assert.equal(Boolean(applied.editConfig.brandBanner), false, 'brandBanner requires a saved banner');
});

test('fullDemoStyleFromOptions and applyChannelStyleToFullDemo resolve custom HUDs and fall back cleanly', () => {
  const customThemeId = '11111111-1111-4111-8111-111111111111';
  const customThemes = [
    {
      id: customThemeId,
      base: CUSTOM_HUD_THEMES[0]?.id ?? 'arena',
      name: 'Mi Tema',
      ct: '42C9E8',
      t: 'FFB32C',
      background: '101927',
    },
  ];
  const base = baseFullDemoOptions();
  const styled = applyChannelStyleToFullDemo({
    radarAvailable: true,
    options: base,
    style: {
      full_demo: {
        hud_theme_id: customThemeId,
        compact_header: true,
        hide_loadout: false,
        round_win_banner: true,
        win_probability: false,
        cliphub_radar: true,
        trueview: true,
        overlay_design: 'hud',
        halftime_scoreboard: true,
        subscribe_button: true,
        opening_hook: true,
        second_camera: true,
        second_camera_max: 3,
        brand_watermark: true,
        brand_banner: true,
        transitions_enabled: false,
        team_voices: true,
        voice_gain: 1.4,
        game_gain: 0.8,
        subtitles: true,
      },
    },
    customThemes,
    brandKit: FULL_BRAND_KIT,
  });
  assert.equal(isFullDemoOptions(styled), true);
  assert.equal(styled.overlays.hud_custom?.name, 'Mi Tema');
  assert.equal(styled.overlays.hud_options?.compact_header, true);
  assert.equal(styled.capture.cliphub_radar, true);
  assert.equal(styled.capture.trueview, true);
  assert.equal(styled.overlays.theme, 'hud');
  assert.equal(styled.overlays.halftime, true);
  assert.equal(styled.overlays.subscribe, true);
  assert.equal(styled.hook?.enabled, true);
  assert.equal(styled.second_camera?.max_windows, 3);
  assert.ok(styled.overlays.brand?.watermark);
  assert.ok(styled.overlays.brand?.banner);
  assert.equal(styled.transitions?.enabled, false);
  assert.equal(styled.subtitles?.enabled, true);

  const extracted = fullDemoStyleFromOptions(styled, customThemes);
  assert.equal(extracted.hud_theme_id, customThemeId);

  const deletedThemeFallback = applyChannelStyleToFullDemo({
    radarAvailable: true,
    options: base,
    style: { full_demo: extracted },
    customThemes: [],
    brandKit: FULL_BRAND_KIT,
  });
  assert.equal(isFullDemoOptions(deletedThemeFallback), true);
  assert.equal(deletedThemeFallback.overlays.hud_theme, CUSTOM_HUD_THEMES[0]?.id);
  assert.equal(deletedThemeFallback.overlays.hud_custom, undefined);

  const nativeApplied = applyChannelStyleToFullDemo({
    radarAvailable: true,
    options: styled,
    style: {
      full_demo: {
        ...extracted,
        hud_theme_id: 'native',
        cliphub_radar: true,
      },
    },
    customThemes,
    brandKit: FULL_BRAND_KIT,
  });
  assert.equal(isFullDemoOptions(nativeApplied), true);
  assert.equal(nativeApplied.capture.hud_profile, NATIVE_HUD_CAPTURE_PROFILE);
  assert.equal(nativeApplied.overlays.hud_theme, undefined);
  assert.equal(nativeApplied.capture.cliphub_radar, undefined);
});

test('a saved Tournament radar follows map availability without changing the saved preference', () => {
  const options = baseFullDemoOptions();
  const fullDemo = fullDemoStyleFromOptions(options, []);
  const style = { full_demo: { ...fullDemo, hud_theme_id: 'huasopeek', cliphub_radar: true } };
  const supported = applyChannelStyleToFullDemo({ options, style, radarAvailable: true });
  assert.equal(supported.capture.cliphub_radar, true);
  const unsupported = applyChannelStyleToFullDemo({ options: supported, style, radarAvailable: false });
  assert.equal(unsupported.capture.cliphub_radar, undefined);
  assert.equal(unsupported.overlays.hud_theme, 'huasopeek');
  assert.equal(style.full_demo.cliphub_radar, true);
  const optedOut = { full_demo: { ...style.full_demo, cliphub_radar: false } };
  assert.equal(applyChannelStyleToFullDemo({ options: supported, style: optedOut, radarAvailable: true }).capture.cliphub_radar, undefined);
});

test('shortOverlaysSummary lists active Short overlays', () => {
  const base = defaultShortSettings([]);
  assert.equal(shortOverlaysSummary({ ...base.editConfig, centeredKillfeed: false }), 'Solo efectos');
  assert.match(shortOverlaysSummary({ ...base.editConfig, playBadges: true, overlayLanguage: 'en' }), /Insignias/);
  assert.match(shortOverlaysSummary({ ...base.editConfig, overlayLanguage: 'en' }), /Textos en inglés/);
});
