import type { ReelIntent } from './reel-store';
import { fullDemoPlanEdit, isFullDemoSnapshot } from '../full-demo-plan.ts';
import { isBrandBanner, isBrandWatermark, isSubscribeBannerChoice } from '../brand-kit.ts';
import { isCustomHudTheme } from '../custom-hud.ts';
import { isPlayerCardId } from '../player-cards.ts';
import { coerceRadarOpacity, isRadarPosition, isRadarSize } from '../radar-overlay.ts';
import {
  DEFAULT_PRE_ROLL_SECONDS,
  HOOK_MODES,
  isAffiliateStyle,
  isCaptureHud,
  isDemoSource,
  isHookMode,
  isKeyDropStyle,
  isOverlayTheme,
  isPreRollSeconds,
  isVictimReplaySpeed,
  normalizeAffiliateFamily,
  type EditConfig,
  type HookMode,
  type HookVariantOutput,
  type Video,
} from './types.ts';
import { dataPlane } from './dataplane.ts';
import { pinRenderRevision } from './render-revision.ts';

export type EffectiveRenderMusic =
  | { mode: 'clean' }
  | { mode: 'music'; songId: string; musicVolume: number; gameVolume?: number };

/** Parses the orchestrator edit wire; accepts both killEffect and kill_effect. */
export function parseEffectiveEditConfig(value: unknown): EditConfig | undefined {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return undefined;
  const edit = value as Record<string, unknown>;
  if (Object.hasOwn(edit, 'full_demo')) {
    if (!isFullDemoSnapshot(edit.full_demo)) return undefined;
    return fullDemoPlanEdit(edit.full_demo);
  }
  const formats = new Set<EditConfig['format']>(['short-9x16', 'landscape-16x9']);
  const killEffects = new Set<EditConfig['killEffect']>(['clean', 'punch-in', 'velocity', 'freeze-flash', 'shake', 'glitch']);
  const transitions = new Set<EditConfig['transition']>(['cut', 'flash', 'whip', 'dip', 'glitch', 'zoom-whip']);
  const covers = new Set<EditConfig['coverStrategy']>(['generated-gameplay', 'no-cover']);
  let killEffectRaw: string | undefined;
  if (typeof edit.killEffect === 'string') {
    killEffectRaw = edit.killEffect;
  } else if (typeof edit.kill_effect === 'string') {
    killEffectRaw = edit.kill_effect;
  }
  if (
    typeof edit.format !== 'string' ||
    !formats.has(edit.format as EditConfig['format']) ||
    killEffectRaw === undefined ||
    !killEffects.has(killEffectRaw as EditConfig['killEffect']) ||
    typeof edit.transition !== 'string' ||
    !transitions.has(edit.transition as EditConfig['transition']) ||
    typeof edit.cover_strategy !== 'string' ||
    !covers.has(edit.cover_strategy as EditConfig['coverStrategy']) ||
    typeof edit.intro !== 'boolean' ||
    typeof edit.outro !== 'boolean' ||
    typeof edit.hook_text !== 'boolean' ||
    typeof edit.kill_counter !== 'boolean'
  ) {
    return undefined;
  }
  const parsed: EditConfig = {
    format: edit.format as EditConfig['format'],
    killEffect: killEffectRaw as EditConfig['killEffect'],
    transition: edit.transition as EditConfig['transition'],
    coverStrategy: edit.cover_strategy as EditConfig['coverStrategy'],
    intro: edit.intro,
    outro: edit.outro,
    hookText: edit.hook_text,
    killCounter: edit.kill_counter,
    matchRecap: edit.match_recap === true,
    voiceComms: edit.voice_comms === true,
    nativeHud: edit.native_hud === true,
  };
  if (edit.death_reel === true) parsed.deathReel = true;
  if (edit.separate_shorts === true) parsed.separateShorts = true;
  if (!parsed.deathReel && !parsed.matchRecap) {
    const rawVariants = edit.hook_variants;
    if (Array.isArray(rawVariants)) {
      const variants = HOOK_MODES.filter((mode) => rawVariants.includes(mode));
      if (variants.length >= 2) parsed.hookVariants = variants;
      else if (variants.length === 1) parsed.hook = variants[0];
    }
    if (!parsed.hookVariants && isHookMode(edit.hook)) {
      parsed.hook = edit.hook;
    }
  }
  if (edit.capture_120fps === true) parsed.capture120Fps = true;
  if (edit.impact_sound === true) parsed.impactSound = true;
  if (edit.victim_replay === true) parsed.victimReplay = true;
  if (parsed.victimReplay && isVictimReplaySpeed(edit.victim_replay_speed)) parsed.victimReplaySpeed = edit.victim_replay_speed;
  if (isPreRollSeconds(edit.pre_roll_seconds) && edit.pre_roll_seconds !== DEFAULT_PRE_ROLL_SECONDS) parsed.preRollSeconds = edit.pre_roll_seconds;
  if (isCaptureHud(edit.capture_hud)) parsed.captureHud = edit.capture_hud;
  if (edit.portrait_safe_killfeed === true) parsed.portraitSafeKillfeed = true;
  if (edit.subtitles === true) {
    parsed.subtitles = true;
    const hidden = Array.isArray(edit.subtitles_hidden) ? edit.subtitles_hidden.filter((id) => typeof id === 'string') : [];
    if (hidden.length > 0) parsed.subtitlesHidden = hidden;
  }
  if (edit.play_badges === true) parsed.playBadges = true;
  if (edit.win_probability === true) parsed.winProbability = true;
  if (edit.player_labels === true) parsed.playerLabels = true;
  if (edit.grenade_trails === true) parsed.grenadeTrails = true;
  if (edit.stats_card === true) parsed.statsCard = true;
  if (isPlayerCardId(edit.opening_card)) parsed.openingCard = edit.opening_card;
  if (isPlayerCardId(edit.end_card)) parsed.endCard = edit.end_card;
  if (isPlayerCardId(edit.cover_card)) parsed.coverCard = edit.cover_card;
  // The effective edit holds the kit copy the render used; true is a request that has not been rendered yet.
  if (edit.brand_watermark === true || isBrandWatermark(edit.brand_watermark)) parsed.brandWatermark = true;
  if (edit.brand_banner === true || isBrandBanner(edit.brand_banner)) parsed.brandBanner = true;
  if (isSubscribeBannerChoice(edit.subscribe_banner)) parsed.subscribeBanner = true;
  if (edit.centered_killfeed === true) parsed.centeredKillfeed = true;
  if (edit.vertical_hud === true) parsed.verticalHud = true;
  if (parsed.verticalHud && isCustomHudTheme(edit.vertical_hud_theme)) parsed.verticalHudTheme = edit.vertical_hud_theme;
  if (edit.radar === true) {
    parsed.radar = true;
    if (isRadarPosition(edit.radar_position)) parsed.radarPosition = edit.radar_position;
    if (isRadarSize(edit.radar_size)) parsed.radarSize = edit.radar_size;
    const radarOpacity = coerceRadarOpacity(edit.radar_opacity);
    if (radarOpacity !== undefined) parsed.radarOpacity = radarOpacity;
  }
  if (
    typeof edit.voice_volume === 'number' &&
    Number.isFinite(edit.voice_volume) &&
    edit.voice_volume >= 0 &&
    edit.voice_volume <= 1
  ) {
    parsed.voiceVolume = edit.voice_volume;
  }
  if (edit.overlay_language === 'en') parsed.overlayLanguage = 'en';
  if (typeof edit.intro_text === 'string') parsed.introText = edit.intro_text;
  if (typeof edit.outro_text === 'string') parsed.outroText = edit.outro_text;
  const family =
    typeof edit.keydrop_family === 'string' ? normalizeAffiliateFamily(edit.keydrop_family) : '';
  if (typeof edit.keydrop_style === 'string') {
    if (family && isAffiliateStyle(family, edit.keydrop_style) && isKeyDropStyle(edit.keydrop_style)) {
      parsed.keyDropFamily = family;
      parsed.keyDropStyle = edit.keydrop_style;
    } else if (!family && isKeyDropStyle(edit.keydrop_style)) {
      parsed.keyDropFamily = 'KEYDROP';
      parsed.keyDropStyle = edit.keydrop_style;
    }
  }
  if (typeof edit.keydrop_code === 'string') {
    parsed.keyDropCode = edit.keydrop_code;
  }
  if (typeof edit.keydrop_position_y === 'number' && Number.isFinite(edit.keydrop_position_y)) {
    parsed.keyDropPositionY = edit.keydrop_position_y;
  }
  if (typeof edit.keydrop_start_seconds === 'number' && Number.isFinite(edit.keydrop_start_seconds)) {
    parsed.keyDropStartSeconds = edit.keydrop_start_seconds;
  }
  if (typeof edit.keydrop_end_seconds === 'number' && Number.isFinite(edit.keydrop_end_seconds)) {
    parsed.keyDropEndSeconds = edit.keydrop_end_seconds;
  }
  if (isDemoSource(edit.demo_source)) {
    parsed.demoSource = edit.demo_source;
  }
  if (typeof edit.overlay_theme === 'string' && isOverlayTheme(edit.overlay_theme)) {
    parsed.overlayTheme = edit.overlay_theme;
  }
  return parsed;
}

/** Parses the durable music snapshot returned by the render-variant API. */
export function parseEffectiveRenderMusic(value: unknown): EffectiveRenderMusic | undefined {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return undefined;
  const music = value as Record<string, unknown>;
  if (typeof music.key !== 'string' || typeof music.volume !== 'number' || !Number.isFinite(music.volume)) {
    return undefined;
  }
  if (music.key === '' && music.volume === 0) return { mode: 'clean' };
  if (music.key === '' || music.volume <= 0 || music.volume > 1) return undefined;
  const parsed: Extract<EffectiveRenderMusic, { mode: 'music' }> = {
    mode: 'music',
    songId: music.key,
    musicVolume: music.volume,
  };
  if (
    typeof music.game_volume === 'number' &&
    Number.isFinite(music.game_volume) &&
    music.game_volume >= 0 &&
    music.game_volume <= 1
  ) {
    parsed.gameVolume = music.game_volume;
  }
  return parsed;
}

/** Applies server-confirmed music to the durable local intent. */
export function applyEffectiveRenderMusic(intent: ReelIntent, music: EffectiveRenderMusic): boolean {
  if (music.mode === 'clean') {
    const changed =
      intent.mode !== 'clean' ||
      intent.songId !== undefined ||
      intent.musicVolume !== undefined ||
      intent.gameVolume !== undefined;
    intent.mode = 'clean';
    delete intent.songId;
    delete intent.musicVolume;
    delete intent.gameVolume;
    return changed;
  }

  const changed =
    intent.mode !== 'music' ||
    intent.songId !== music.songId ||
    intent.musicVolume !== music.musicVolume ||
    intent.gameVolume !== music.gameVolume;
  intent.mode = 'music';
  intent.songId = music.songId;
  intent.musicVolume = music.musicVolume;
  if (music.gameVolume !== undefined) {
    intent.gameVolume = music.gameVolume;
  } else {
    delete intent.gameVolume;
  }
  return changed;
}

/** Rehydrates live card fields from the latest durable local intent. */
export function hydrateVideoFromIntent(video: Video, intent: ReelIntent): Video {
  const next: Video = {
    ...video,
    mode: intent.mode,
    songId: intent.songId,
    musicVolume: intent.musicVolume,
    gameVolume: intent.gameVolume,
    editConfig: intent.editConfig,
  };
  if (intent.selectedCoverName) {
    next.selectedCoverName = intent.selectedCoverName;
  } else {
    delete next.selectedCoverName;
  }
  return next;
}

export function hasHookVariants(edit?: Pick<EditConfig, 'hookVariants'>): boolean {
  return (edit?.hookVariants?.length ?? 0) >= 2;
}

export function buildHookVariantOutputs({
  jobId,
  variant,
  videoNames,
  revision,
}: {
  jobId: string;
  variant: string;
  videoNames?: readonly string[];
  revision?: string;
}): HookVariantOutput[] | undefined {
  if (!videoNames || videoNames.length < 2) return undefined;
  const dp = dataPlane();
  const byMode = new Map<HookMode, HookVariantOutput>();
  for (const name of videoNames) {
    if (!name.startsWith('hook-')) continue;
    const mode = name.slice(5);
    if (!isHookMode(mode)) continue;
    byMode.set(mode, {
      mode,
      name,
      url: pinRenderRevision(dp.videoUrl(jobId, variant, name), revision),
    });
  }
  if (byMode.size < 2) return undefined;
  return HOOK_MODES.map((mode) => byMode.get(mode)).filter((entry): entry is HookVariantOutput => entry !== undefined);
}

/** Removes URLs that belong to an older render revision. */
export function clearVideoArtifactUrls(video: Video): Video {
  const next = { ...video };
  delete next.downloadUrl;
  delete next.thumbnailUrl;
  delete next.artifactRevision;
  delete next.hookVariants;
  return next;
}
