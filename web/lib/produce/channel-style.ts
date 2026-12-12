import {
  GAME_VOLUME_DEFAULT_PERCENT,
  MUSIC_VOLUME_DEFAULT_PERCENT,
  MUSIC_VOLUME_MIN_PERCENT,
} from '../api/reel-music.ts';
import { coerceEditConfig } from '../api/reel-store.ts';
import type { EditConfig, Preset, Song } from '../api/types.ts';
import { brandBannerOf, brandSubscribeOf, brandWatermarkOf, type BrandKit, type BrandOverlay } from '../brand-kit.ts';
import type { FullDemoChannelStyle, MusicChannelStyle, ShortChannelStyle, ChannelStyle } from '../channel-style.ts';
import {
  CUSTOM_HUD_CAPTURE_PROFILE,
  CUSTOM_HUD_THEMES,
  NATIVE_HUD_CAPTURE_PROFILE,
  isCustomHudTheme,
} from '../custom-hud.ts';
import {
  FULL_DEMO_CAMERA_DEFAULT,
  currentFullDemoOptions,
  withFullDemoHook,
  withFullDemoStoryOverlay,
  type FullDemoOptions,
} from '../full-demo-plan.ts';
import { hudStyleOf, sameHudStyle, type UserHudTheme } from '../hud-themes.ts';
import { constrainEditConfig, withPresetLimits } from '../reel-brief.ts';
import { shortsPresetsForFormat } from '../reel-format.ts';
import type { ShortSettings } from './short-draft.ts';

export function shortStyleFromSettings(settings: ShortSettings): {
  short: ShortChannelStyle;
  music: MusicChannelStyle;
} {
  const edit = settings.editConfig;
  const short: ShortChannelStyle = {
    ...(settings.variant ? { variant: settings.variant } : {}),
    kill_effect: edit.killEffect,
    transition: edit.transition,
    ...(edit.preRollSeconds ? { pre_roll_seconds: edit.preRollSeconds } : {}),
    intro: edit.intro,
    outro: edit.outro,
    ...(edit.introText ? { intro_text: edit.introText } : {}),
    ...(edit.outroText ? { outro_text: edit.outroText } : {}),
    hook_text: edit.hookText,
    kill_counter: edit.killCounter,
    centered_killfeed: edit.centeredKillfeed === true,
    vertical_hud: edit.verticalHud === true,
    ...(edit.verticalHud && edit.verticalHudTheme ? { vertical_hud_theme: edit.verticalHudTheme } : {}),
    radar: edit.radar === true,
    ...(edit.radar && edit.radarPosition ? { radar_position: edit.radarPosition } : {}),
    ...(edit.radar && edit.radarSize ? { radar_size: edit.radarSize } : {}),
    ...(edit.radar && edit.radarOpacity !== undefined ? { radar_opacity: edit.radarOpacity } : {}),
    play_badges: edit.playBadges === true,
    win_probability: edit.winProbability === true,
    player_labels: edit.playerLabels === true,
    grenade_trails: edit.grenadeTrails === true,
    stats_card: edit.statsCard === true && !edit.endCard,
    ...(edit.openingCard ? { opening_card: edit.openingCard } : {}),
    ...(edit.endCard ? { end_card: edit.endCard } : {}),
    ...(edit.coverCard ? { cover_card: edit.coverCard } : {}),
    cover_strategy: edit.coverStrategy,
    ...(edit.capture120Fps ? { capture_120fps: true } : {}),
    ...(edit.impactSound ? { impact_sound: true } : {}),
    victim_replay: edit.victimReplay === true,
    ...(edit.victimReplay && edit.victimReplaySpeed ? { victim_replay_speed: edit.victimReplaySpeed } : {}),
    voice_comms: edit.voiceComms,
    subtitles: edit.subtitles === true && edit.voiceComms,
    brand_watermark: edit.brandWatermark === true,
    brand_banner: edit.brandBanner === true && !edit.keyDropStyle,
    subscribe_banner: edit.subscribeBanner === true,
    ...(edit.keyDropStyle && !edit.brandBanner
      ? {
          keydrop_family: edit.keyDropFamily ?? 'KEYDROP',
          keydrop_style: edit.keyDropStyle,
          ...(edit.keyDropCode ? { keydrop_code: edit.keyDropCode } : {}),
          ...(edit.keyDropStartSeconds !== undefined ? { keydrop_start_seconds: edit.keyDropStartSeconds } : {}),
          ...(edit.keyDropEndSeconds !== undefined ? { keydrop_end_seconds: edit.keyDropEndSeconds } : {}),
        }
      : {}),
    ...(edit.overlayLanguage === 'en' ? { overlay_language: 'en' } : {}),
  };
  const music: MusicChannelStyle = {
    ...(settings.songId ? { song_id: settings.songId } : {}),
    ...(settings.songId && settings.songTitle ? { song_title: settings.songTitle } : {}),
    music_volume: settings.musicVolume,
    game_volume: settings.gameVolume,
  };
  return { short, music };
}

export function applyChannelStyleToShort({
  current,
  style,
  presets = [],
  songs = [],
  brandKit,
}: {
  current: ShortSettings;
  style: ChannelStyle;
  presets?: readonly Preset[];
  songs?: readonly Song[];
  brandKit?: BrandKit | null;
}): ShortSettings {
  const short = style.short;
  const music = style.music;
  const shortPresets = shortsPresetsForFormat([...presets], 'short-9x16');
  let variant = current.variant;
  if (short?.variant) {
    if (shortPresets.length === 0 || shortPresets.some((p) => p.name === short.variant)) {
      variant = short.variant;
    }
  }
  const chosenPreset = shortPresets.find((p) => p.name === variant) ?? null;

  let nextEdit: EditConfig = { ...current.editConfig };
  if (short) {
    const brandWatermark = short.brand_watermark && (brandKit === undefined || brandKit === null || Boolean(brandKit.logo));
    const brandBanner = short.brand_banner && (brandKit === undefined || brandKit === null || Boolean(brandKit.banner));
    const raw: EditConfig = {
      format: 'short-9x16',
      killEffect: short.kill_effect ?? current.editConfig.killEffect,
      transition: short.transition ?? current.editConfig.transition,
      ...(short.pre_roll_seconds ? { preRollSeconds: short.pre_roll_seconds } : {}),
      intro: short.intro,
      outro: short.outro,
      introText: short.intro ? (short.intro_text ?? '') : '',
      outroText: short.outro ? (short.outro_text ?? '') : '',
      hookText: short.hook_text,
      killCounter: short.kill_counter,
      centeredKillfeed: short.centered_killfeed || short.vertical_hud,
      verticalHud: short.vertical_hud,
      ...(short.vertical_hud && short.vertical_hud_theme ? { verticalHudTheme: short.vertical_hud_theme } : {}),
      radar: short.radar,
      ...(short.radar && short.radar_position ? { radarPosition: short.radar_position } : {}),
      ...(short.radar && short.radar_size ? { radarSize: short.radar_size } : {}),
      ...(short.radar && short.radar_opacity !== undefined ? { radarOpacity: short.radar_opacity } : {}),
      playBadges: short.play_badges,
      winProbability: short.win_probability,
      playerLabels: short.player_labels,
      grenadeTrails: short.grenade_trails,
      statsCard: short.stats_card && !short.end_card,
      ...(short.opening_card ? { openingCard: short.opening_card } : {}),
      ...(short.end_card ? { endCard: short.end_card } : {}),
      ...(short.cover_card ? { coverCard: short.cover_card } : {}),
      coverStrategy: short.cover_strategy ?? 'generated-gameplay',
      ...(short.capture_120fps ? { capture120Fps: true } : {}),
      ...(short.impact_sound ? { impactSound: true } : {}),
      victimReplay: short.victim_replay,
      ...(short.victim_replay && short.victim_replay_speed ? { victimReplaySpeed: short.victim_replay_speed } : {}),
      voiceComms: short.voice_comms,
      subtitles: short.subtitles && short.voice_comms,
      matchRecap: false,
      nativeHud: false,
      ...(current.editConfig.deathReel ? { deathReel: true } : {}),
      brandWatermark,
      brandBanner,
      subscribeBanner: short.subscribe_banner,
      ...(!brandBanner && short.keydrop_style
        ? {
            keyDropFamily: short.keydrop_family ?? 'KEYDROP',
            keyDropStyle: short.keydrop_style,
            ...(short.keydrop_code ? { keyDropCode: short.keydrop_code } : {}),
            ...(short.keydrop_start_seconds !== undefined ? { keyDropStartSeconds: short.keydrop_start_seconds } : {}),
            ...(short.keydrop_end_seconds !== undefined ? { keyDropEndSeconds: short.keydrop_end_seconds } : {}),
          }
        : {}),
      ...(short.overlay_language === 'en' ? { overlayLanguage: 'en' } : {}),
    };
    nextEdit = withPresetLimits(constrainEditConfig(coerceEditConfig(raw)), chosenPreset);
  }

  let songId = current.songId;
  let songTitle = current.songTitle;
  let musicDecided = current.musicDecided;
  let musicVolume = current.musicVolume;
  let gameVolume = current.gameVolume;

  if (music) {
    if (music.song_id) {
      const matched = songs.find((s) => s.id === music.song_id);
      if (songs.length === 0 || matched) {
        songId = music.song_id;
        songTitle = matched?.title ?? music.song_title ?? music.song_id;
        musicDecided = true;
      }
    } else {
      songId = null;
      songTitle = null;
      musicDecided = true;
    }
    if (typeof music.music_volume === 'number' && music.music_volume >= MUSIC_VOLUME_MIN_PERCENT && music.music_volume <= 100) {
      musicVolume = music.music_volume;
    } else {
      musicVolume = MUSIC_VOLUME_DEFAULT_PERCENT;
    }
    if (typeof music.game_volume === 'number' && music.game_volume >= 0 && music.game_volume <= 100) {
      gameVolume = music.game_volume;
    } else {
      gameVolume = GAME_VOLUME_DEFAULT_PERCENT;
    }
  }

  return {
    ...current,
    variant,
    songId,
    songTitle,
    musicDecided,
    musicVolume,
    gameVolume,
    editConfig: nextEdit,
  };
}

export function fullDemoStyleFromOptions(
  options: FullDemoOptions,
  customThemes: readonly UserHudTheme[],
): FullDemoChannelStyle {
  let hudThemeId = 'native';
  if (options.overlays.hud_theme) {
    const custom = options.overlays.hud_custom;
    const matched = custom
      ? customThemes.find((t) => t.base === options.overlays.hud_theme && sameHudStyle(hudStyleOf(t), custom))
      : undefined;
    hudThemeId = matched?.id ?? options.overlays.hud_theme;
  }
  return {
    hud_theme_id: hudThemeId,
    compact_header: options.overlays.hud_options?.compact_header === true,
    hide_loadout: options.overlays.hud_options?.hide_loadout === true,
    round_win_banner: options.overlays.hud_options?.round_win_banner === true,
    win_probability: options.overlays.hud_options?.win_probability === true,
    cliphub_radar: options.capture.cliphub_radar === true,
    trueview: options.capture.trueview === true,
    overlay_design: options.overlays.theme === 'hud' ? 'hud' : 'neon-violet',
    halftime_scoreboard: options.overlays.halftime === true,
    subscribe_button: options.overlays.subscribe === true,
    opening_hook: options.hook?.enabled === true,
    second_camera: options.second_camera?.enabled === true,
    ...(options.second_camera?.enabled
      ? { second_camera_max: options.second_camera.max_windows || FULL_DEMO_CAMERA_DEFAULT }
      : {}),
    brand_watermark: options.overlays.brand?.watermark !== undefined,
    brand_banner: options.overlays.brand?.banner !== undefined,
    transitions_enabled: options.transitions?.enabled ?? true,
    team_voices: options.audio.voice.enabled,
    voice_gain: options.audio.voice.gain,
    game_gain: options.audio.game.gain,
    subtitles: options.subtitles?.enabled === true,
  };
}

export function applyChannelStyleToFullDemo({
  options,
  radarAvailable,
  style,
  customThemes = [],
  brandKit,
}: {
  options: FullDemoOptions;
  radarAvailable: boolean;
  style: ChannelStyle;
  customThemes?: readonly UserHudTheme[];
  brandKit?: BrandKit | null;
}): FullDemoOptions {
  const fd = style.full_demo;
  if (!fd) return options;

  let hudProfile: FullDemoOptions['capture']['hud_profile'] = CUSTOM_HUD_CAPTURE_PROFILE;
  let hudTheme: string | undefined = CUSTOM_HUD_THEMES[0]?.id;
  let hudCustom = options.overlays.hud_custom;

  if (fd.hud_theme_id === 'native') {
    hudProfile = NATIVE_HUD_CAPTURE_PROFILE;
    hudTheme = undefined;
    hudCustom = undefined;
  } else if (fd.hud_theme_id) {
    const matched = customThemes.find((t) => t.id === fd.hud_theme_id);
    if (matched) {
      hudTheme = matched.base;
      hudCustom = hudStyleOf(matched);
    } else if (isCustomHudTheme(fd.hud_theme_id)) {
      hudTheme = fd.hud_theme_id;
      hudCustom = undefined;
    } else {
      hudTheme = CUSTOM_HUD_THEMES[0]?.id;
      hudCustom = undefined;
    }
  } else if (options.overlays.hud_theme) {
    hudTheme = options.overlays.hud_theme;
  } else {
    hudProfile = NATIVE_HUD_CAPTURE_PROFILE;
    hudTheme = undefined;
    hudCustom = undefined;
  }

  const isNative = hudTheme === undefined;
  const {
    hud_theme: _prevTheme,
    hud_custom: _prevCustom,
    hud_options: _prevHudOpts,
    hud_portrait: prevPortrait,
    brand: prevBrand,
    ...restOverlays
  } = options.overlays;

  const { trueview: _tv, cliphub_radar: _radar, ...restCapture } = options.capture;

  const watermark = resolveBrandPart(fd.brand_watermark, brandKit ? brandWatermarkOf(brandKit) : undefined, prevBrand?.watermark);
  const banner = resolveBrandPart(fd.brand_banner, brandKit ? brandBannerOf(brandKit) : undefined, prevBrand?.banner);
  const subscribeCard = resolveBrandPart(fd.subscribe_button, brandKit ? brandSubscribeOf(brandKit) : undefined, prevBrand?.subscribe);
  const nextBrand: BrandOverlay = {
    ...(watermark ? { watermark } : {}),
    ...(banner ? { banner } : {}),
    ...(subscribeCard ? { subscribe: subscribeCard } : {}),
  };

  let next: FullDemoOptions = {
    ...options,
    capture: {
      ...restCapture,
      hud_profile: hudProfile,
      ...(fd.trueview ? { trueview: true } : {}),
      ...(!isNative && radarAvailable && fd.cliphub_radar ? { cliphub_radar: true } : {}),
    },
    overlays: {
      ...restOverlays,
      theme: fd.overlay_design === 'hud' ? 'hud' : 'neon-violet',
      ...(hudTheme ? { hud_theme: hudTheme } : {}),
      ...(hudTheme && prevPortrait ? { hud_portrait: prevPortrait } : {}),
      ...(hudTheme && hudCustom ? { hud_custom: hudCustom } : {}),
      ...(!isNative
        ? {
            hud_options: {
              compact_header: fd.compact_header,
              hide_loadout: fd.hide_loadout,
              round_win_banner: fd.round_win_banner,
              win_probability: fd.win_probability,
            },
          }
        : {}),
      ...(Object.keys(nextBrand).length > 0 ? { brand: nextBrand } : {}),
    },
    audio: {
      ...options.audio,
      voice: {
        ...options.audio.voice,
        enabled: fd.team_voices ?? options.audio.voice.enabled,
        ...(typeof fd.voice_gain === 'number' ? { gain: fd.voice_gain } : {}),
      },
      game: {
        ...options.audio.game,
        ...(typeof fd.game_gain === 'number' ? { gain: fd.game_gain } : {}),
      },
    },
    ...(options.transitions
      ? { transitions: { ...options.transitions, enabled: fd.transitions_enabled ?? true } }
      : {}),
  };

  next = withFullDemoStoryOverlay(next, 'halftime', fd.halftime_scoreboard);
  next = withFullDemoStoryOverlay(next, 'subscribe', fd.subscribe_button, subscribeCard);
  next = withFullDemoHook(next, fd.opening_hook);

  if (fd.second_camera) {
    next = {
      ...next,
      second_camera: {
        ...next.second_camera,
        enabled: true,
        max_windows: fd.second_camera_max || next.second_camera?.max_windows || FULL_DEMO_CAMERA_DEFAULT,
      },
    };
  } else {
    const { second_camera: _cam, ...withoutCam } = next;
    next = withoutCam;
  }

  if (fd.subtitles && next.audio.voice.enabled) {
    next = {
      ...next,
      subtitles: {
        enabled: true,
        ...(next.subtitles?.hidden ? { hidden: next.subtitles.hidden } : {}),
      },
    };
  } else {
    const { subtitles: _subs, ...withoutSubs } = next;
    next = withoutSubs;
  }

  return currentFullDemoOptions(next);
}

function resolveBrandPart<T>(enabled: boolean, fromKit: T | undefined, fallback: T | undefined): T | undefined {
  if (!enabled) return undefined;
  return fromKit ?? fallback;
}

export function shortOverlaysSummary(edit: EditConfig): string {
  const parts: string[] = [];
  if (edit.killCounter) parts.push('Kill counter');
  if (edit.verticalHud && edit.format === 'short-9x16' && !edit.deathReel) parts.push('HUD vertical');
  if ((edit.centeredKillfeed || edit.verticalHud) && edit.format === 'short-9x16' && !edit.deathReel) parts.push('Kill feed centrada');
  if (edit.radar) parts.push('Radar');
  if ((edit.hookVariants?.length ?? 0) >= 2) parts.push(`Gancho A/B (${edit.hookVariants?.length})`);
  else if (edit.hook === 'best_kill') parts.push('Gancho mejor kill');
  else if (edit.hook === 'text' || edit.hookText) parts.push('Título');
  if (edit.intro || edit.outro) parts.push('Apertura / cierre');
  if (edit.playBadges) parts.push('Insignias');
  if (edit.winProbability) parts.push('Prob. de victoria');
  if (edit.playerLabels) parts.push('Nombres y vida');
  if (edit.grenadeTrails) parts.push('Estelas de granadas');
  if (edit.endCard && edit.format === 'short-9x16') parts.push('Carta de jugador');
  else if (edit.statsCard && edit.format === 'short-9x16') parts.push('Estadísticas');
  if (edit.capture120Fps) parts.push('120 FPS');
  if (edit.impactSound && edit.format === 'short-9x16' && !edit.deathReel) parts.push('Sonido de impacto');
  if (edit.victimReplay) parts.push('Repetición');
  if (edit.brandWatermark) parts.push('Marca de agua');
  if (edit.brandBanner && !edit.keyDropStyle) parts.push('Sponsor');
  if (edit.subscribeBanner) parts.push('Like y suscripción');
  if (edit.keyDropStyle) parts.push('Afiliado');
  if (edit.overlayLanguage === 'en') parts.push('Textos en inglés');
  return parts.length > 0 ? parts.join(' + ') : 'Solo efectos';
}
