import { apiFetch } from './api/edition-fetch.ts';
import {
  isAffiliateStyle,
  isKeyDropStyle,
  isPreRollSeconds,
  isVictimReplaySpeed,
  normalizeAffiliateFamily,
  type AffiliateFamily,
  type EditConfig,
  type KeyDropStyle,
  type PreRollSeconds,
  type VictimReplaySpeed,
} from './api/types.ts';
import { isCustomHudTheme } from './custom-hud.ts';
import { serverError } from './human-error.ts';
import { isOverlayLanguage, type OverlayLanguage } from './overlay-language.ts';
import { isPlayerCardId } from './player-cards.ts';
import { coerceRadarOpacity, isRadarPosition, isRadarSize, type RadarPosition, type RadarSize } from './radar-overlay.ts';

export const CHANNEL_STYLE_API = '/api/channel-style';

export type ShortChannelStyle = {
  variant?: string;
  kill_effect?: EditConfig['killEffect'];
  transition?: EditConfig['transition'];
  pre_roll_seconds?: PreRollSeconds;
  intro: boolean;
  outro: boolean;
  intro_text?: string;
  outro_text?: string;
  hook_text: boolean;
  kill_counter: boolean;
  centered_killfeed: boolean;
  vertical_hud: boolean;
  vertical_hud_theme?: string;
  radar: boolean;
  radar_position?: RadarPosition;
  radar_size?: RadarSize;
  radar_opacity?: number;
  play_badges: boolean;
  win_probability: boolean;
  player_labels: boolean;
  grenade_trails: boolean;
  stats_card: boolean;
  opening_card?: string;
  end_card?: string;
  cover_card?: string;
  cover_strategy?: EditConfig['coverStrategy'];
  capture_120fps?: boolean;
  impact_sound?: boolean;
  victim_replay: boolean;
  victim_replay_speed?: VictimReplaySpeed;
  voice_comms: boolean;
  subtitles: boolean;
  brand_watermark: boolean;
  brand_banner: boolean;
  subscribe_banner: boolean;
  keydrop_family?: AffiliateFamily | '';
  keydrop_style?: KeyDropStyle | '';
  keydrop_code?: string;
  keydrop_start_seconds?: number;
  keydrop_end_seconds?: number;
  overlay_language?: OverlayLanguage;
};

export type MusicChannelStyle = {
  song_id?: string;
  song_title?: string;
  music_volume?: number;
  game_volume?: number;
};

export type FullDemoChannelStyle = {
  hud_theme_id?: string;
  compact_header: boolean;
  hide_loadout: boolean;
  round_win_banner: boolean;
  win_probability: boolean;
  cliphub_radar: boolean;
  trueview: boolean;
  overlay_design?: 'neon-violet' | 'hud';
  halftime_scoreboard: boolean;
  subscribe_button: boolean;
  opening_hook: boolean;
  second_camera: boolean;
  second_camera_max?: number;
  brand_watermark: boolean;
  brand_banner: boolean;
  transitions_enabled?: boolean;
  team_voices?: boolean;
  voice_gain?: number;
  game_gain?: number;
  subtitles: boolean;
};

export type ChannelStyle = {
  use_brand_kit?: boolean;
  short?: ShortChannelStyle;
  music?: MusicChannelStyle;
  full_demo?: FullDemoChannelStyle;
};

function record(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function isKillEffect(value: unknown): value is EditConfig['killEffect'] {
  return (
    value === 'clean' ||
    value === 'punch-in' ||
    value === 'velocity' ||
    value === 'freeze-flash' ||
    value === 'shake' ||
    value === 'glitch'
  );
}

function isTransition(value: unknown): value is EditConfig['transition'] {
  return (
    value === 'cut' ||
    value === 'flash' ||
    value === 'whip' ||
    value === 'dip' ||
    value === 'glitch' ||
    value === 'zoom-whip'
  );
}

function parseShortChannelStyle(value: unknown): ShortChannelStyle | undefined {
  if (!record(value)) return undefined;
  const out: ShortChannelStyle = {
    intro: value.intro === true,
    outro: value.outro === true,
    hook_text: value.hook_text === true,
    kill_counter: value.kill_counter === true,
    centered_killfeed: value.centered_killfeed === true,
    vertical_hud: value.vertical_hud === true,
    radar: value.radar === true,
    play_badges: value.play_badges === true,
    win_probability: value.win_probability === true,
    player_labels: value.player_labels === true,
    grenade_trails: value.grenade_trails === true,
    stats_card: value.stats_card === true,
    ...(value.capture_120fps === true ? { capture_120fps: true } : {}),
    ...(value.impact_sound === true ? { impact_sound: true } : {}),
    victim_replay: value.victim_replay === true,
    voice_comms: value.voice_comms === true,
    subtitles: value.subtitles === true,
    brand_watermark: value.brand_watermark === true,
    brand_banner: value.brand_banner === true,
    subscribe_banner: value.subscribe_banner === true,
  };
  if (typeof value.variant === 'string' && value.variant !== '') out.variant = value.variant;
  if (isKillEffect(value.kill_effect)) out.kill_effect = value.kill_effect;
  if (isTransition(value.transition)) out.transition = value.transition;
  if (isPreRollSeconds(value.pre_roll_seconds)) out.pre_roll_seconds = value.pre_roll_seconds;
  if (typeof value.intro_text === 'string' && value.intro_text !== '') out.intro_text = value.intro_text;
  if (typeof value.outro_text === 'string' && value.outro_text !== '') out.outro_text = value.outro_text;
  if (isCustomHudTheme(value.vertical_hud_theme)) out.vertical_hud_theme = value.vertical_hud_theme;
  if (isRadarPosition(value.radar_position)) out.radar_position = value.radar_position;
  if (isRadarSize(value.radar_size)) out.radar_size = value.radar_size;
  const opacity = coerceRadarOpacity(value.radar_opacity);
  if (opacity !== undefined) out.radar_opacity = opacity;
  if (isPlayerCardId(value.opening_card)) out.opening_card = value.opening_card;
  if (isPlayerCardId(value.end_card)) out.end_card = value.end_card;
  if (isPlayerCardId(value.cover_card)) out.cover_card = value.cover_card;
  if (value.cover_strategy === 'no-cover' || value.cover_strategy === 'generated-gameplay') {
    out.cover_strategy = value.cover_strategy;
  }
  if (isVictimReplaySpeed(value.victim_replay_speed)) out.victim_replay_speed = value.victim_replay_speed;
  const family = typeof value.keydrop_family === 'string' ? normalizeAffiliateFamily(value.keydrop_family) : '';
  if (typeof value.keydrop_style === 'string' && value.keydrop_style !== '') {
    if (family && isAffiliateStyle(family, value.keydrop_style) && isKeyDropStyle(value.keydrop_style)) {
      out.keydrop_family = family;
      out.keydrop_style = value.keydrop_style;
    } else if (!family && isKeyDropStyle(value.keydrop_style)) {
      out.keydrop_family = 'KEYDROP';
      out.keydrop_style = value.keydrop_style;
    }
  }
  if (typeof value.keydrop_code === 'string' && value.keydrop_code !== '') out.keydrop_code = value.keydrop_code;
  if (typeof value.keydrop_start_seconds === 'number' && Number.isFinite(value.keydrop_start_seconds)) {
    out.keydrop_start_seconds = value.keydrop_start_seconds;
  }
  if (typeof value.keydrop_end_seconds === 'number' && Number.isFinite(value.keydrop_end_seconds)) {
    out.keydrop_end_seconds = value.keydrop_end_seconds;
  }
  if (isOverlayLanguage(value.overlay_language)) out.overlay_language = value.overlay_language;
  return out;
}

function parseMusicChannelStyle(value: unknown): MusicChannelStyle | undefined {
  if (!record(value)) return undefined;
  const out: MusicChannelStyle = {};
  if (typeof value.song_id === 'string' && value.song_id !== '') out.song_id = value.song_id;
  if (typeof value.song_title === 'string' && value.song_title !== '') out.song_title = value.song_title;
  if (typeof value.music_volume === 'number' && Number.isFinite(value.music_volume)) out.music_volume = value.music_volume;
  if (typeof value.game_volume === 'number' && Number.isFinite(value.game_volume)) out.game_volume = value.game_volume;
  return out;
}

function parseFullDemoChannelStyle(value: unknown): FullDemoChannelStyle | undefined {
  if (!record(value)) return undefined;
  const out: FullDemoChannelStyle = {
    compact_header: value.compact_header === true,
    hide_loadout: value.hide_loadout === true,
    round_win_banner: value.round_win_banner === true,
    win_probability: value.win_probability === true,
    cliphub_radar: value.cliphub_radar === true,
    trueview: value.trueview === true,
    halftime_scoreboard: value.halftime_scoreboard === true,
    subscribe_button: value.subscribe_button === true,
    opening_hook: value.opening_hook === true,
    second_camera: value.second_camera === true,
    brand_watermark: value.brand_watermark === true,
    brand_banner: value.brand_banner === true,
    subtitles: value.subtitles === true,
  };
  if (typeof value.hud_theme_id === 'string' && value.hud_theme_id !== '') out.hud_theme_id = value.hud_theme_id;
  if (value.overlay_design === 'hud' || value.overlay_design === 'neon-violet') {
    out.overlay_design = value.overlay_design;
  }
  if (typeof value.second_camera_max === 'number' && Number.isInteger(value.second_camera_max)) {
    out.second_camera_max = value.second_camera_max;
  }
  if (typeof value.transitions_enabled === 'boolean') out.transitions_enabled = value.transitions_enabled;
  if (typeof value.team_voices === 'boolean') out.team_voices = value.team_voices;
  if (typeof value.voice_gain === 'number' && Number.isFinite(value.voice_gain)) out.voice_gain = value.voice_gain;
  if (typeof value.game_gain === 'number' && Number.isFinite(value.game_gain)) out.game_gain = value.game_gain;
  return out;
}

export function parseChannelStyle(value: unknown): ChannelStyle | undefined {
  if (!record(value)) return undefined;
  const short = value.short !== undefined ? parseShortChannelStyle(value.short) : undefined;
  const music = value.music !== undefined ? parseMusicChannelStyle(value.music) : undefined;
  const fullDemo = value.full_demo !== undefined ? parseFullDemoChannelStyle(value.full_demo) : undefined;
  return {
    ...(value.use_brand_kit === true ? { use_brand_kit: true } : {}),
    ...(short ? { short } : {}),
    ...(music ? { music } : {}),
    ...(fullDemo ? { full_demo: fullDemo } : {}),
  };
}

export function hasShortChannelStyle(style: ChannelStyle | undefined): boolean {
  return Boolean(style?.short || style?.music);
}

export function hasFullDemoChannelStyle(style: ChannelStyle | undefined): boolean {
  return Boolean(style?.full_demo);
}

async function call(init?: RequestInit): Promise<ChannelStyle> {
  const response = await apiFetch(CHANNEL_STYLE_API, { cache: 'no-store', ...init });
  const body: unknown = await response.json().catch(() => null);
  if (!response.ok) {
    throw serverError(record(body) && typeof body.error === 'string' ? body.error : 'No se pudo leer el estilo del canal.', response);
  }
  const style = parseChannelStyle(body);
  if (!style) throw new Error('Studio devolvió un estilo del canal que no se puede leer.');
  return style;
}

export function getChannelStyle(signal?: AbortSignal): Promise<ChannelStyle> {
  return call({ signal });
}

export function saveChannelStyle(style: ChannelStyle): Promise<ChannelStyle> {
  return call({ method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(style) });
}
