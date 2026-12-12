import type { EditConfig } from './api/types.ts';
import { CUSTOM_HUD_CAPTURE_PROFILE, CUSTOM_HUD_LEGACY_CAPTURE_PROFILE, CUSTOM_HUD_THEMES, NATIVE_HUD_CAPTURE_PROFILE, hudTakesPortrait, isCustomHudCaptureProfile, isCustomHudTheme } from './custom-hud.ts';
import { fullDemoTransitionPreset } from './full-demo-transitions.ts';
import { isHudOptions, isHudStyle, isHudTeamNames, type HudOptions, type HudTeamNames } from './hud-themes.ts';
import { uploadForm, type UploadProgress } from './api/upload.ts';
import { isBrandOverlay, type BrandOverlay, type BrandSubscribe } from './brand-kit.ts';
import { apiFetch } from './api/edition-fetch.ts';
import { serverError } from './human-error.ts';

export const FULL_DEMO_PROFILE = 'full-demo-pov-chill-v1';
export const FULL_DEMO_CAPTURE_VARIANT = 'gameplay-pov-60';
export const FULL_DEMO_PLANNER_VERSION = 'full-demo-editorial-v2';
export const FULL_DEMO_FREEZE_SECONDS = 2;
export const FULL_DEMO_CAMERA_DEFAULT = 5;
export const FULL_DEMO_CAMERA_MAX = 10;
const FULL_DEMO_CAMERA_REMOVED_MAX = 60;
const UUID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const SHA256 = /^[0-9a-f]{64}$/;

// Validate the wire at the boundary. Keep the original document, including demo
// evidence: projecting only UI fields would change the server-approved hash.
type Guard<T> = (value: unknown) => value is T;
type Guarded<G> = G extends Guard<infer T> ? T : never;
function record(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}
function object<S extends Record<string, Guard<unknown>>, O extends keyof S = never>(shape: S, optional: readonly O[] = []): Guard<Omit<{ [K in keyof S]: Guarded<S[K]> }, O> & Partial<Pick<{ [K in keyof S]: Guarded<S[K]> }, O>>> {
  return (value): value is Omit<{ [K in keyof S]: Guarded<S[K]> }, O> & Partial<Pick<{ [K in keyof S]: Guarded<S[K]> }, O>> => record(value)
    && Object.keys(value).every((key) => Object.hasOwn(shape, key))
    && Object.entries(shape).every(([key, guard]) => optional.includes(key as O) && !Object.hasOwn(value, key) || guard(value[key]));
}
function oneOf<const T extends string[]>(...values: T): Guard<T[number]> {
  return (value): value is T[number] => typeof value === 'string' && values.some((entry) => entry === value);
}
function number(min: number, max: number): Guard<number> {
  return (value): value is number => typeof value === 'number' && Number.isFinite(value) && value >= min && value <= max;
}
const integer: Guard<number> = (value): value is number => typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
const string: Guard<string> = (value): value is string => typeof value === 'string' && value.length <= 16384;
const boolean: Guard<boolean> = (value): value is boolean => typeof value === 'boolean';
const hash: Guard<string> = (value): value is string => typeof value === 'string' && SHA256.test(value);
const uuid: Guard<string> = (value): value is string => typeof value === 'string' && UUID.test(value) && value !== '00000000-0000-0000-0000-000000000000';
function nullable<T>(guard: Guard<T>): Guard<T | null> {
  return (value): value is T | null => value === null || guard(value);
}
function array<T>(guard: Guard<T>, limit = 10000): Guard<T[]> {
  return (value): value is T[] => Array.isArray(value) && value.length <= limit && value.every(guard);
}
const assetRef = object({ id: uuid, sha256: hash });
export type FullDemoAssetRef = Guarded<typeof assetRef>;
function integerRange(min: number, max: number): Guard<number> {
  return (value): value is number => integer(value) && value >= min && value <= max;
}
const transitionOptions = object({
  enabled: boolean, duration_frames: integerRange(6, 18), whip: boolean,
  direction: oneOf('left', 'right', 'up', 'down', 'alternate', 'follow-motion'),
  whip_strength: number(.02, .2), blur_pixels: integerRange(0, 64),
  zoom: boolean, zoom_percent: number(5, 15), zoom_anchor: oneOf('cut', 'last-kill', 'round-end'),
  flash: boolean, flash_frames: integerRange(2, 4), flash_intensity: number(.02, .2),
  rgb_split: boolean, rgb_pixels: integerRange(1, 6),
  whoosh: boolean, whoosh_gain_db: number(-36, -6), impact: boolean, impact_gain_db: number(-36, -6),
  impact_duration_ms: integerRange(80, 400), impact_frequency: integerRange(35, 90),
  comms_tail_seconds: number(0, 1.5), game_fade_ms: integerRange(0, 250), game_tail_lowpass_hz: integerRange(0, 12000),
});
export type FullDemoTransitionOptions = Guarded<typeof transitionOptions>;
const bumperSlot = object({ enabled: boolean, video: nullable(assetRef) });
// Mirrors recapplan.BumperOptions. The keys `bumpers` and `bumpers.sponsor` are
// optional and never defaulted in: Go omits them when absent, so adding them
// locally would dirty an approved plan. The sponsor clip plays right after the
// second gameplay round (after the only round when there is just one).
const bumperOptions = object({ intro: bumperSlot, outro: bumperSlot, sponsor: bumperSlot }, ['sponsor']);
/**
 * The retired sponsor group (`options.sponsor`, `sponsor_placement`, timeline
 * role `sponsor`). Old approved snapshots and browser drafts still carry it, so
 * it stays readable, but `currentFullDemoOptions` never lets it back on the wire.
 */
const legacy: Guard<Record<string, unknown>> = record;
export type FullDemoBumperOptions = Guarded<typeof bumperOptions>;
export function isFullDemoBumperOptions(value: unknown): value is FullDemoBumperOptions {
  return bumperOptions(value);
}
// Mirrors recapplan.ProSettings: the server resolves it from its catalog, so
// the limits are CS2's viewmodel ranges and the 1080p capture height.
const proSettings = object({
  player_id: string, name: string, width: integerRange(640, 3840), height: integerRange(480, 2160), scaling: oneOf('stretched', 'black-bars', 'native'),
  capture_width: integerRange(1080, 1920), capture_height: integerRange(1080, 1080),
  viewmodel_fov: number(54, 68), viewmodel_offset_x: number(-2.5, 2.5), viewmodel_offset_y: number(-2, 2), viewmodel_offset_z: number(-2, 2),
});
export type FullDemoProSettings = Guarded<typeof proSettings>;
// The catalog entry as the server sends it: `settings` is what a plan stores for that pro.
const proPlayer = object({
  id: string, name: string, team: string, aliases: array(string, 20), width: integer, height: integer, scaling: string,
  viewmodel: record, source: string, updated: string, settings: proSettings,
}, ['aliases']);
export type FullDemoProPlayer = Guarded<typeof proPlayer>;
const roundTitle = object({ round: integerRange(1, 999), title: string });
export type FullDemoRoundTitle = Guarded<typeof roundTitle>;
const optionsShape = object({
  profile_id: oneOf(FULL_DEMO_PROFILE), source_kind: oneOf('demo', 'premier', 'professional', 'faceit'),
  capture: object({
    hud_profile: oneOf(NATIVE_HUD_CAPTURE_PROFILE, 'native', CUSTOM_HUD_CAPTURE_PROFILE, CUSTOM_HUD_LEGACY_CAPTURE_PROFILE), xray: (value): value is false => value === false,
    camera_policy: oneOf('strict-first-person'), contract_version: oneOf('full-demo-observer-v1'),
    crosshair: object({ mode: oneOf('observed', 'provided-code'), code: string, allow_capture_default: boolean }),
    // Go omits it when off, so only a present key can mean TrueView.
    trueview: boolean,
    cliphub_radar: boolean,
    pro_settings: proSettings,
  }, ['trueview', 'cliphub_radar', 'pro_settings']),
  editorial: object({
    freeze_seconds: number(0, 20), keep_freeze_voice: boolean, voice_context_seconds: number(0, 3), max_freeze_seconds: number(0, 60),
    death_tail_seconds: number(0, 3), round_tail_seconds: number(0, 2), allow_safe_tail_trim: boolean,
    manual_ranges: array(object({ round_id: string, start_tick: integer, end_tick: integer }), 200),
  }),
  audio: object({
    voice: object({ enabled: boolean, gain: number(0, 2), team_policy: oneOf('same-side-at-packet'), normalization: oneOf('bounded-activity-v1', 'none'), approved_fallback: oneOf('block', 'without-voice') }),
    game: object({ gain: number(0, 2), voice_priority: boolean }),
    music: object({
      enabled: boolean, assets: array(assetRef, 20), reference_level: oneOf('track-lufs-minus-16-v1'), bed_gain_db: number(-24, -18), loop_policy: oneOf('ordered-loop', 'once-pad-silence'),
      ducking: object({ enabled: boolean, game_contribution: number(0, 1), attack_ms: number(1, 2000), release_ms: number(20, 5000), threshold: number(0.001, 1), ratio: number(1, 20) }),
    }),
    loudness: object({ target_i_lufs: number(-14, -14), target_tp_dbtp: number(-1.5, -1.5), target_lra: number(11, 11), policy_version: oneOf('program-aac-v1') }),
  }),
  sponsor: legacy,
  overlays: object({
    roster: boolean, scoreboard: boolean, theme: oneOf('faceit-orange', 'neon-violet', 'hud'), source: oneOf('demo', 'faceit'),
    mode: oneOf('generated', 'screenshots'), team1_image: nullable(assetRef), team2_image: nullable(assetRef), scoreboard_image: nullable(assetRef),
    hud_theme: (value): value is string | undefined => value === undefined || isCustomHudTheme(value),
    hud_portrait: nullable(assetRef),
    // Mirror recapplan's render-only HUD look; Go omits each when empty.
    hud_custom: isHudStyle, hud_options: isHudOptions, team_names: isHudTeamNames,
    // Mirrors recapplan.BrandOverlay, the brand kit copy; it draws with any HUD.
    brand: isBrandOverlay,
    halftime: boolean, subscribe: boolean,
  }, ['mode', 'team1_image', 'team2_image', 'scoreboard_image', 'hud_theme', 'hud_portrait', 'hud_custom', 'hud_options', 'team_names', 'brand', 'halftime', 'subscribe']),
  outputs: object({ media_profile: oneOf('h264-1080p60-aac48-stereo'), cover_policy: oneOf('no-cover', 'generated-gameplay'), metadata_policy: oneOf('factual-v1') }),
  transitions: nullable(transitionOptions),
  bumpers: bumperOptions,
  // Mirrors recapplan.Options.Rounds: Go omits it when every round is in the video.
  rounds: array(integerRange(1, 999), 60),
  round_titles: array(roundTitle, 60),
  // Mirrors recapplan.SubtitleOptions: render only, and Go omits it when off. english is the retired
  // translation of 5.25.0 plans: still readable, but currentFullDemoOptions drops it.
  subtitles: object({ enabled: boolean, english: boolean, hidden: array(string, 2000) }, ['english', 'hidden']),
  hook: object({ enabled: boolean }),
  second_camera: object({ enabled: boolean, max_windows: integerRange(0, FULL_DEMO_CAMERA_MAX), removed: array(string, FULL_DEMO_CAMERA_REMOVED_MAX), selected: array(string, FULL_DEMO_CAMERA_MAX) }, ['removed', 'selected']),
}, ['transitions', 'bumpers', 'sponsor', 'rounds', 'round_titles', 'subtitles', 'hook', 'second_camera']);
export type FullDemoOptions = Guarded<typeof optionsShape>;

/** Old drafts stay readable, but cannot restore voice-driven or adjustable freezes. */
export function fixedFullDemoFreeze(options: FullDemoOptions): FullDemoOptions {
  return { ...options, editorial: { ...options.editorial, freeze_seconds: FULL_DEMO_FREEZE_SECONDS, keep_freeze_voice: false, voice_context_seconds: 0, max_freeze_seconds: FULL_DEMO_FREEZE_SECONDS } };
}

/**
 * Upgrade editable drafts to the intentionally small Full Demo surface.
 *
 * The backend applies the same policy. Keeping it here means a stale browser
 * draft cannot bring back music, capture fallbacks, uploaded overlays, or a
 * finely tuned transition after the corresponding controls disappeared.
 */
export function currentFullDemoOptions(options: FullDemoOptions): FullDemoOptions {
  const { sponsor: legacySponsor, subtitles, hook, second_camera: secondCamera, round_titles: roundTitles, ...fixed } = fixedFullDemoFreeze(options);
  // Mirrors Go's CanonicalNewOptions: a native capture without a theme keeps
  // the player's own CS2 HUD; any other missing theme gets the default one.
  const nativeHud = !fixed.overlays.hud_theme && (fixed.capture.hud_profile === NATIVE_HUD_CAPTURE_PROFILE || fixed.capture.hud_profile === 'native');
  const hudTheme = nativeHud ? undefined : fixed.overlays.hud_theme ?? CUSTOM_HUD_THEMES[0]?.id;
  const { trueview, cliphub_radar: cliphubRadar, pro_settings: proSettings, ...capture } = fixed.capture;
  // Go's `omitempty` leaves retired image fields out of persisted plans. Do
  // the same here so an already-approved document does not become dirty just
  // because the old screenshot option disappeared from the form.
  const { team1_image: _team1Image, team2_image: _team2Image, scoreboard_image: _scoreboardImage, hud_portrait: portrait, hud_custom: hudCustom, hud_options: hudOptions, team_names: teamNames, brand, halftime, subscribe, ...overlays } = fixed.overlays;
  if (!nativeHud && !hudTheme) throw new Error('No hay diseños de HUD disponibles.');
  return {
    ...fixed,
    capture: {
      ...capture,
      hud_profile: nativeHud ? NATIVE_HUD_CAPTURE_PROFILE : CUSTOM_HUD_CAPTURE_PROFILE,
      crosshair: { ...fixed.capture.crosshair, mode: 'observed', code: '', allow_capture_default: false },
      ...(trueview ? { trueview: true } : {}),
      ...(cliphubRadar && !nativeHud ? { cliphub_radar: true } : {}),
      // Go omits it when no pro is chosen; an empty id never goes on the wire.
      ...(proSettings?.player_id ? { pro_settings: proSettings } : {}),
    },
    editorial: { ...fixed.editorial, death_tail_seconds: 3, round_tail_seconds: 2, allow_safe_tail_trim: true, manual_ranges: [] },
    audio: {
      ...fixed.audio,
      // Game and voice levels stay editable (0–2, validated by the shape); the
      // rest of the audio policy is automatic and mirrors Go's CanonicalNewOptions.
      voice: { ...fixed.audio.voice, team_policy: 'same-side-at-packet', normalization: 'bounded-activity-v1', approved_fallback: 'block' },
      game: { ...fixed.audio.game, voice_priority: false },
      loudness: { target_i_lufs: -14, target_tp_dbtp: -1.5, target_lra: 11, policy_version: 'program-aac-v1' },
      music: {
        enabled: false,
        assets: [],
        reference_level: 'track-lufs-minus-16-v1',
        bed_gain_db: -21,
        loop_policy: 'ordered-loop',
        ducking: { enabled: true, game_contribution: 0, attack_ms: 20, release_ms: 800, threshold: .025, ratio: 8 },
      },
    },
    overlays: {
      ...overlays,
      roster: true,
      scoreboard: hasFinalScoreboard(fixed.rounds),
      // Mirrors Go's canonicalOverlayTheme: the HUD design or neon; the retired orange theme becomes neon.
      theme: fixed.overlays.theme === 'hud' ? 'hud' : 'neon-violet',
      source: 'demo',
      mode: 'generated',
      ...(hudTheme ? { hud_theme: hudTheme } : {}),
      ...(hudTakesPortrait(hudTheme) && portrait ? { hud_portrait: portrait } : {}),
      ...(hudTheme ? hudLook(hudCustom, hudOptions, teamNames) : {}),
      ...brandOverlay(brand, subscribe === true),
      ...(halftime ? { halftime: true } : {}),
      ...(subscribe ? { subscribe: true } : {}),
    },
    transitions: { ...fullDemoTransitionPreset(), enabled: fixed.transitions?.enabled ?? true },
    outputs: { ...fixed.outputs, cover_policy: 'no-cover', metadata_policy: 'factual-v1' },
    ...legacySponsorBumper(fixed.bumpers, legacySponsor),
    ...subtitleOptions(subtitles),
    ...(hook?.enabled ? { hook: { enabled: true } } : {}),
    ...canonicalSecondCamera(secondCamera),
    ...canonicalRoundTitles(roundTitles),
  };
}

function canonicalRoundTitles(roundTitles: FullDemoOptions['round_titles']): Pick<FullDemoOptions, 'round_titles'> {
  if (!roundTitles || roundTitles.length === 0) return {};
  const map = new Map<number, string>();
  for (const rt of roundTitles) {
    const trimmed = rt.title.trim();
    if (rt.round >= 1 && rt.round <= 999 && trimmed !== '') {
      map.set(rt.round, trimmed.slice(0, 240));
    }
  }
  if (map.size === 0) return {};
  return {
    round_titles: [...map.entries()]
      .sort((a, b) => a[0] - b[0])
      .map(([round, title]) => ({ round, title })),
  };
}

export function withFullDemoRoundTitles(options: FullDemoOptions, roundTitles: readonly FullDemoRoundTitle[]): FullDemoOptions {
  const { round_titles: _previous, ...rest } = options;
  return { ...rest, ...canonicalRoundTitles([...roundTitles]) };
}

function canonicalSecondCamera(camera: FullDemoOptions['second_camera']): Pick<FullDemoOptions, 'second_camera'> {
  if (!camera?.enabled) return {};
  const selected = [...new Set(camera.selected ?? [])].sort();
  if (selected.length > 0) return { second_camera: { enabled: true, max_windows: selected.length, selected } };
  const removed = [...new Set(camera.removed ?? [])].sort();
  return { second_camera: { enabled: true, max_windows: camera.max_windows || FULL_DEMO_CAMERA_DEFAULT, ...(removed.length > 0 ? { removed } : {}) } };
}

/** Mirrors Go's canonicalSubtitles: off is omitted and the hidden ids are sorted, so one choice has one plan hash. */
function subtitleOptions(subtitles: FullDemoOptions['subtitles']): Pick<FullDemoOptions, 'subtitles'> {
  if (!subtitles?.enabled) return {};
  const hidden = [...new Set((subtitles.hidden ?? []).map((id) => id.toLowerCase()))].sort();
  return { subtitles: { enabled: true, ...(hidden.length > 0 ? { hidden } : {}) } };
}

/** Go's omitzero drops false switches and empty names, so the draft does the same and an approved plan stays clean. */
function hudLook(custom: FullDemoOptions['overlays']['hud_custom'], options: HudOptions | undefined, names: HudTeamNames | undefined): Partial<FullDemoOptions['overlays']> {
  const switches: HudOptions = {
    ...(options?.compact_header ? { compact_header: true } : {}),
    ...(options?.hide_loadout ? { hide_loadout: true } : {}),
    ...(options?.round_win_banner ? { round_win_banner: true } : {}),
    ...(options?.win_probability ? { win_probability: true } : {}),
  };
  const teams: HudTeamNames = { ...(names?.ct_start ? { ct_start: names.ct_start } : {}), ...(names?.t_start ? { t_start: names.t_start } : {}) };
  return {
    ...(custom ? { hud_custom: custom } : {}),
    ...(Object.keys(switches).length > 0 ? { hud_options: switches } : {}),
    ...(Object.keys(teams).length > 0 ? { team_names: teams } : {}),
  };
}

/** Go's omitzero drops an empty brand overlay and omitempty each missing half. */
function brandOverlay(brand: BrandOverlay | undefined, subscribe: boolean): { brand?: BrandOverlay } {
  const kept: BrandOverlay = {
    ...(brand?.watermark ? { watermark: brand.watermark } : {}),
    ...(brand?.banner ? { banner: brand.banner } : {}),
    ...(subscribe && brand?.subscribe ? { subscribe: brand.subscribe } : {}),
  };
  return Object.keys(kept).length > 0 ? { brand: kept } : {};
}

/** An old draft's chosen sponsor video moves to the sponsor slot; an empty or disabled one is dropped. */
function legacySponsorBumper(bumpers: FullDemoOptions['bumpers'], sponsor: unknown): Pick<FullDemoOptions, 'bumpers'> | Record<string, never> {
  if (bumpers?.sponsor || !record(sponsor) || sponsor.enabled !== true || !assetRef(sponsor.video)) return {};
  const off = { enabled: false, video: null };
  return { bumpers: { intro: bumpers?.intro ?? off, outro: bumpers?.outro ?? off, sponsor: { enabled: true, video: sponsor.video } } };
}

/**
 * Limits the video to some source rounds, or back to every round with null or
 * an empty list. The key is left out for every round, as Go omits it.
 */
export function withFullDemoRounds(options: FullDemoOptions, rounds: readonly number[] | null): FullDemoOptions {
  const { rounds: _previous, ...rest } = options;
  const sorted = [...new Set(rounds ?? [])].sort((a, b) => a - b);
  const overlays = { ...rest.overlays, scoreboard: hasFinalScoreboard(sorted) };
  return sorted.length === 0 ? { ...rest, overlays } : { ...rest, overlays, rounds: sorted };
}

function hasFinalScoreboard(rounds: readonly number[] | undefined): boolean {
  return rounds?.length !== 1;
}

export type FullDemoStoryOverlay = 'halftime' | 'subscribe';

export function withFullDemoStoryOverlay(options: FullDemoOptions, overlay: FullDemoStoryOverlay, enabled: boolean, card?: BrandSubscribe): FullDemoOptions {
  const { halftime, subscribe, brand, ...overlays } = options.overlays;
  const chosen = { halftime: Boolean(halftime), subscribe: Boolean(subscribe), [overlay]: enabled };
  const { subscribe: previousCard, ...otherBrand } = brand ?? {};
  let nextCard = previousCard;
  if (overlay === 'subscribe') nextCard = enabled ? card : undefined;
  const nextBrand: BrandOverlay = { ...otherBrand, ...(nextCard ? { subscribe: nextCard } : {}) };
  return { ...options, overlays: {
    ...overlays,
    ...(Object.keys(nextBrand).length > 0 ? { brand: nextBrand } : {}),
    ...(chosen.halftime ? { halftime: true } : {}),
    ...(chosen.subscribe ? { subscribe: true } : {}),
  } };
}

export function withFullDemoHook(options: FullDemoOptions, enabled: boolean): FullDemoOptions {
  const { hook: _previous, ...rest } = options;
  return enabled ? { ...rest, hook: { enabled: true } } : rest;
}

export function withFullDemoSecondCamera(options: FullDemoOptions, enabled: boolean): FullDemoOptions {
  const { second_camera: previous, ...rest } = options;
  return enabled ? { ...rest, second_camera: { ...previous, enabled: true, max_windows: previous?.max_windows || FULL_DEMO_CAMERA_DEFAULT } } : rest;
}

export function withFullDemoCameraMax(options: FullDemoOptions, max: number): FullDemoOptions {
  if (!options.second_camera?.enabled) return options;
  const clamped = Math.min(FULL_DEMO_CAMERA_MAX, Math.max(1, Math.round(max)));
  return { ...options, second_camera: { ...options.second_camera, max_windows: clamped } };
}

export function withFullDemoCameraRemoved(options: FullDemoOptions, change: { id: string | null; removed: boolean }): FullDemoOptions {
  const camera = options.second_camera;
  if (!camera?.enabled) return options;
  const { removed: previous = [], ...rest } = camera;
  const { id } = change;
  let next: string[] = [];
  if (id !== null) next = change.removed ? [...new Set([...previous, id])].sort() : previous.filter((entry) => entry !== id);
  return { ...options, second_camera: next.length > 0 ? { ...rest, removed: next } : rest };
}

export function withFullDemoCameraSelection(options: FullDemoOptions, change: { selected: readonly string[]; allIds: readonly string[] }): FullDemoOptions {
  if (!options.second_camera?.enabled) return options;
  const picked = [...new Set(change.selected)].sort().slice(0, FULL_DEMO_CAMERA_MAX);
  if (picked.length > 0) return { ...options, second_camera: { enabled: true, max_windows: picked.length, selected: picked } };
  const removed = [...new Set(change.allIds)].sort().slice(0, FULL_DEMO_CAMERA_REMOVED_MAX);
  return { ...options, second_camera: { enabled: true, max_windows: FULL_DEMO_CAMERA_DEFAULT, ...(removed.length > 0 ? { removed } : {}) } };
}

export function withFullDemoCameraAuto(options: FullDemoOptions, max = FULL_DEMO_CAMERA_DEFAULT): FullDemoOptions {
  if (!options.second_camera?.enabled) return options;
  const clamped = Math.min(FULL_DEMO_CAMERA_MAX, Math.max(1, Math.round(max)));
  return { ...options, second_camera: { enabled: true, max_windows: clamped } };
}

export function isFullDemoOptions(value: unknown): value is FullDemoOptions {
  if (!optionsShape(value)) return false;
  const { editorial, capture } = value;
  const lowpass = value.transitions?.game_tail_lowpass_hz ?? 0;
  if (lowpass > 0 && lowpass < 200) return false;
  if (Boolean(value.overlays.hud_theme) !== isCustomHudCaptureProfile(capture.hud_profile)) return false;
  if (value.overlays.hud_portrait && !hudTakesPortrait(value.overlays.hud_theme)) return false;
  if (!value.overlays.hud_theme && (value.overlays.hud_custom || value.overlays.hud_options || value.overlays.team_names)) return false;
  if (editorial.max_freeze_seconds < editorial.freeze_seconds) return false;
  if (capture.crosshair.mode === 'observed' && capture.crosshair.code !== '') return false;
  if (capture.crosshair.mode === 'provided-code' && !/^CSGO(?:-[ABCDEFGHJKLMNOPQRSTUVWXYZabcdefhijkmnopqrstuvwxyz23456789]{5}){5}$/.test(capture.crosshair.code)) return false;
  const ranges = editorial.manual_ranges;
  return new Set(ranges.map((range) => range.round_id)).size === ranges.length
    && ranges.every((range) => range.round_id !== '' && range.end_tick > range.start_tick);
}

const interval = object({ start: integer, end: integer });
const notice = object({ code: string, message: string, round_id: (value): value is string | undefined => value === undefined || string(value) }, ['round_id']);
const round = object({
  round_id: string, source_round_number: integer, live_start_tick: integer, round_end_tick: integer, death_tick: nullable(integer),
  requested_start_tick: integer, requested_end_tick: integer, live_end_tick: integer, capture_start_tick: integer, capture_end_tick: integer, effective_end_tick: integer,
  start_reason: string, end_reason: string, bounds_evidence: string, excluded_intervals: nullable(array(interval)),
  kills: nullable(array(record, 1000)), utility: nullable(array(record, 1000)),
});
const cameraWindow = object({
  id: string, round_id: string, round: integer, kill_tick: integer, start_tick: integer, end_tick: integer,
  enemy_steamid64: string, enemy_name: string, score: number(-1e9, 1e9), move_units: number(0, 1e9),
});
export type FullDemoCameraWindow = Guarded<typeof cameraWindow>;
const documentShape = object({
  schema_version: oneOf('1.0'), plan_id: uuid, revision: integer, plan_hash: hash, planner_version: oneOf('full-demo-editorial-v1', FULL_DEMO_PLANNER_VERSION),
  crosshairs: nullable(array(object({ tick: integer, code: string }), 4096)),
  input: object({ demo_sha256: hash, target_steamid64: (value): value is string => typeof value === 'string' && /^\d{17}$/.test(value), facts_ref: string, facts_hash: hash }),
  clock: object({ source_clock_kind: oneOf('ingame_tick'), tick_rate: number(1, 1024), output_fps: number(60, 60), audio_sample_rate: number(48000, 48000) }),
  options: isFullDemoOptions, rounds: array(round, 200),
  voice: object({ availability: string, index_ref: string, index_hash: string, extractor_version: string, clock_kind: string, activity: nullable(array(interval)), selected_packets: integer, excluded_packets: integer }),
  assets: nullable(array(object({ ref: assetRef, duration_frames: integer, has_video: boolean, has_audio: boolean, has_image: boolean, title: string, creator: string, source_url: string, permission: string, attribution: string }, ['has_image']), 100)),
  sponsor_placement: legacy,
  // 'sponsor' only appears in documents approved before the sponsor became a bumper slot; current plans
  // emit 'round' and 'bumper' (reason 'intro-bumper', 'sponsor-bumper' or 'outro-bumper').
  timeline: nullable(array(object({ role: oneOf('round', 'sponsor', 'bumper'), source_ref: string, source_start_tick: integer, source_end_tick: integer, source_offset_frames: integer, start_frame: integer, end_frame: integer, start_sample: integer, end_sample: integer, reason: string }))),
  warnings: nullable(array(notice, 1000)), blockers: nullable(array(notice, 1000)),
  hook: object({ round_id: string, first_kill_tick: integer, last_kill_tick: integer, kills: integer }),
  second_camera: object({ windows: array(cameraWindow, FULL_DEMO_CAMERA_MAX) }),
}, ['sponsor_placement', 'hook', 'second_camera']);
export type FullDemoDocument = Guarded<typeof documentShape>;
const snapshotShape = object({ document: documentShape, approval: object({ approved_plan_hash: hash, allow_safe_tail_trim: boolean, timestamp: string }) });
export type FullDemoSnapshot = Guarded<typeof snapshotShape>;

export function isFullDemoSnapshot(value: unknown): value is FullDemoSnapshot {
  return snapshotShape(value) && value.approval.approved_plan_hash === value.document.plan_hash
    && Number.isFinite(Date.parse(value.approval.timestamp))
    && value.approval.allow_safe_tail_trim === value.document.options.editorial.allow_safe_tail_trim
    && value.document.rounds.length > 0 && (value.document.timeline?.length ?? 0) > 0 && (value.document.blockers?.length ?? 0) === 0;
}

/** Canonical UI comparison ignores plan IDs, approval time and object key order. */
export function fullDemoOptionsKey(options: FullDemoOptions): string {
  return canonicalJSON(options);
}
export function fullDemoTimingKey({ rounds, editorial, hook, transitions, bumpers, overlays, round_titles }: FullDemoOptions): string {
  const { halftime, roster, scoreboard } = overlays;
  return canonicalJSON({ rounds, editorial, hook, transitions, bumpers, halftime, roster, scoreboard, round_titles });
}

function canonicalJSON(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonicalJSON).join(',')}]`;
  if (record(value)) return `{${Object.keys(value).sort().map((key) => `${JSON.stringify(key)}:${canonicalJSON(value[key])}`).join(',')}}`;
  return JSON.stringify(value) ?? 'null';
}
export function fullDemoApprovalKey(document: FullDemoDocument, options: FullDemoOptions): string | null {
  return document.planner_version === FULL_DEMO_PLANNER_VERSION
    && fullDemoOptionsKey(document.options) === fullDemoOptionsKey(currentFullDemoOptions(document.options))
    && fullDemoOptionsKey(document.options) === fullDemoOptionsKey(options) && document.rounds.length > 0
    && (document.timeline?.length ?? 0) > 0 && (document.blockers?.length ?? 0) === 0 ? document.plan_hash : null;
}
export function approveFullDemo(document: FullDemoDocument, timestamp = new Date().toISOString()): FullDemoSnapshot {
  if (document.options.overlays.hud_theme && document.options.capture.hud_profile !== CUSTOM_HUD_CAPTURE_PROFILE) throw new Error('Vuelve a preparar la demo completa para aplicar el nuevo HUD y radar.');
  if (document.planner_version !== FULL_DEMO_PLANNER_VERSION || fullDemoOptionsKey(document.options) !== fullDemoOptionsKey(fixedFullDemoFreeze(document.options))) throw new Error('Vuelve a preparar la demo completa con el freeze fijo de 2 segundos.');
  const snapshot = { document, approval: { approved_plan_hash: document.plan_hash, allow_safe_tail_trim: document.options.editorial.allow_safe_tail_trim, timestamp } };
  if (!isFullDemoSnapshot(snapshot)) throw new Error('El plan tiene bloqueos o está incompleto.');
  return snapshot;
}
/**
 * Mirrors recapplan.Options.OverlaySource: the demo origin owns the intro/outro
 * layout; overlays.source only adds FACEIT data to a plain demo.
 */
export function fullDemoOverlaySource(options: FullDemoOptions): EditConfig['demoSource'] {
  if (options.source_kind !== 'demo') return options.source_kind;
  return options.overlays.source === 'faceit' ? 'faceit' : undefined;
}

/** One-line brief for the intro, sponsor and outro clips, e.g. "Intro, sponsor y outro". */
export function bumperSummary(options: Pick<FullDemoOptions, 'bumpers'>): string {
  const bumpers = options.bumpers;
  const parts = [bumpers?.intro.enabled ? 'intro' : null, bumpers?.sponsor?.enabled ? 'sponsor' : null, bumpers?.outro.enabled ? 'outro' : null].filter((part) => part !== null);
  if (parts.length === 0) return 'Desactivados';
  const text = parts.length === 1 ? parts.join('') : `${parts.slice(0, -1).join(', ')} y ${parts.slice(-1).join('')}`;
  return text.charAt(0).toUpperCase() + text.slice(1);
}

export function fullDemoPlanEdit(snapshot: FullDemoSnapshot): EditConfig {
  const options = snapshot.document.options;
  const demoSource = fullDemoOverlaySource(options);
  return {
    fullDemo: snapshot, format: 'landscape-16x9', killEffect: 'clean', transition: 'cut', intro: false, outro: false,
    hookText: false, killCounter: false, matchRecap: true, nativeHud: true, voiceComms: options.audio.voice.enabled,
    voiceVolume: options.audio.voice.gain, coverStrategy: options.outputs.cover_policy, overlayTheme: options.overlays.theme,
    ...(demoSource ? { demoSource } : {}),
  };
}

function planURL(jobId: string, planId?: string): string {
  if (!UUID.test(jobId)) throw new Error('Partida desconocida.');
  return planId === undefined ? `/api/demos/${jobId}/full-demo/plan` : `/api/demos/${jobId}/full-demo/plans/${planId}`;
}
export async function responseJSON(response: Response): Promise<unknown> {
  const value: unknown = await response.json();
  if (!response.ok) {
    const message = record(value) && typeof value.error === 'string' ? value.error : `Solicitud fallida (${response.status}).`;
    throw serverError(message, response, record(value) ? value.code : undefined);
  }
  return value;
}
const cameraCandidate = object({
  id: string, round_id: string, round: integer, kill_tick: integer, start_tick: integer, end_tick: integer,
  round_seconds: integer, enemy_steamid64: string, enemy_name: string, weapon: string, headshot: boolean,
  round_kills: integer, highlights: array(string, 20), score: number(-1e9, 1e9), rank: integer, move_units: number(0, 1e9),
}, ['weapon', 'headshot', 'round_kills', 'highlights']);
export type FullDemoCameraCandidate = Guarded<typeof cameraCandidate>;
const cameraCandidatesShape = object({
  status: oneOf('ready', 'needs_scan', 'unavailable'),
  candidates: array(cameraCandidate, 200),
});
export type FullDemoCameraCandidates = Guarded<typeof cameraCandidatesShape>;
export const isFullDemoEstimate = object({
  duration_seconds: integer,
  capture_seconds: integer,
  camera_seconds: integer,
  processing_seconds_at_1x: integer,
  needed_bytes: integer,
});
export type FullDemoEstimate = Guarded<typeof isFullDemoEstimate>;
// `capture` comes with a saved plan: whether rendering it again opens CS2.
const captureShape = object({
  needed: boolean, missing_rounds: array(integer, 1000), missing_cameras: array(string, 100), omitted_cameras: array(string, 100),
  space: object({ free_bytes: integer, needed_bytes: integer, short: boolean }), estimate: isFullDemoEstimate,
}, ['missing_cameras', 'omitted_cameras', 'space', 'estimate']);
const envelopeShape = object({ radar_available: boolean, document: nullable(documentShape), defaults: isFullDemoOptions, pro_players: array(proPlayer, 500), compatibility: oneOf('legacy-until-planned-and-approved', 'editorial-v1'), capture: captureShape, second_camera_candidates: cameraCandidatesShape, library_match_id: uuid }, ['radar_available', 'pro_players', 'capture', 'second_camera_candidates', 'library_match_id']);
export type FullDemoPlanEnvelope = Guarded<typeof envelopeShape>;
export async function loadFullDemoPlan(jobId: string, signal?: AbortSignal): Promise<FullDemoPlanEnvelope> {
  return envelopeFrom(await apiFetch(planURL(jobId), { cache: 'no-store', signal }));
}
export async function loadFullDemoCameraCandidates(jobId: string, signal?: AbortSignal): Promise<FullDemoCameraCandidates | null> {
  const envelope = await envelopeFrom(await apiFetch(`${planURL(jobId)}?second_camera=1`, { cache: 'no-store', signal }));
  return envelope.second_camera_candidates ?? null;
}
/** The plan a finished version rendered, for Editar in Mis vídeos. */
export async function loadFullDemoPlanVersion({ jobId, planId, signal }: { jobId: string; planId: string; signal?: AbortSignal }): Promise<FullDemoPlanEnvelope> {
  if (!UUID.test(planId)) throw new Error('Plan desconocido.');
  return envelopeFrom(await apiFetch(planURL(jobId, planId), { cache: 'no-store', signal }));
}
async function envelopeFrom(response: Response): Promise<FullDemoPlanEnvelope> {
  const value = await responseJSON(response);
  if (!envelopeShape(value)) throw new Error('El servidor devolvió un plan de demo completa incompatible.');
  return value;
}
export async function saveFullDemoPlan(jobId: string, options: FullDemoOptions, signal?: AbortSignal): Promise<FullDemoDocument> {
  options = currentFullDemoOptions(options);
  if (!isFullDemoOptions(options)) throw new Error('Revisa los valores de captura, transiciones, audio y vídeos añadidos.');
  const value = await responseJSON(await apiFetch(planURL(jobId), { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ options }), signal }));
  if (!documentShape(value)) throw new Error('El servidor devolvió un plan de demo completa incompatible.');
  return value;
}

export type FullDemoProvenance = { title: string; creator: string; source_url: string; permission: string; attribution: string };
/** The server bounds provenance fields in UTF-8 bytes; cut on a code point so the name stays readable. */
function clipUTF8(value: string, maxBytes: number): string {
  const encoder = new TextEncoder();
  let clipped = '';
  let size = 0;
  for (const char of value) {
    size += encoder.encode(char).length;
    if (size > maxBytes) break;
    clipped += char;
  }
  return clipped;
}
/**
 * Declares a local file the user brought to this edit without inventing
 * authorship or a licence. Every Full Demo upload falls back to it, so only
 * the file is required.
 */
export function localFileProvenance(file: File): FullDemoProvenance {
  const title = clipUTF8(file.name, 200);
  return {
    title, creator: 'No declarado', source_url: `local:${encodeURIComponent(title)}`,
    permission: 'Archivo local aportado para esta edición; licencia no declarada.', attribution: '',
  };
}
export type FullDemoUploadOptions = { signal?: AbortSignal; onProgress?: (progress: UploadProgress) => void };
export async function uploadFullDemoBumper(file: File, options: FullDemoUploadOptions = {}): Promise<FullDemoAssetRef> {
  if (!/\.mp4$/i.test(file.name) || (file.type && file.type !== 'video/mp4')) throw new Error('Selecciona un vídeo MP4.');
  // Leave room for the multipart envelope under the existing 2 GiB proxy cap.
  if (file.size === 0 || file.size > 2 * 1024 ** 3 - 2 * 1024 ** 2) throw new Error('El MP4 está vacío o supera el límite de 2 GB.');
  return uploadFullDemoAsset(file, { ...options, provenance: localFileProvenance(file) });
}
export async function uploadFullDemoPortrait(file: File, signal?: AbortSignal): Promise<FullDemoAssetRef> {
  if (file.size === 0 || file.size > 10 * 1024 * 1024) throw new Error('El retrato debe ocupar entre 1 byte y 10 MB.');
  const form = new FormData();
  form.set('image', file);
  const value = await responseJSON(await apiFetch('/api/full-demo/overlay-images', { method: 'POST', body: form, signal }));
  if (!record(value)) throw new Error('No se pudo verificar el retrato.');
  const ref = { id: value.id, sha256: value.sha256 };
  if (!assetRef(ref)) throw new Error('Referencia de retrato inválida.');
  return ref;
}
export async function uploadFullDemoAsset(file: File, options: FullDemoUploadOptions & { provenance: FullDemoProvenance }): Promise<FullDemoAssetRef> {
  const { provenance, signal, onProgress } = options;
  const form = new FormData();
  form.set('video', file);
  form.set('config', JSON.stringify({ provenance }));
  const value = await responseJSON(await uploadForm({ url: '/api/editor/assets', body: form, signal, onProgress }));
  if (!record(value)) throw new Error('El servidor no certificó el archivo subido.');
  // The guarded pair is independent from private storage fields in the upload response.
  const ref = { id: value.id, sha256: value.sha256 };
  if (!assetRef(ref)) throw new Error('Referencia de archivo inválida.');
  return ref;
}
