import { writeDraft } from '../studio-query/drafts.ts';
import type { EditConfig, Play } from '../api/types.ts';
import { coerceEditConfig, DEFAULT_EDIT_CONFIG } from '../api/reel-store.ts';
import { GAME_VOLUME_DEFAULT_PERCENT, MUSIC_VOLUME_DEFAULT_PERCENT, MUSIC_VOLUME_MIN_PERCENT } from '../api/reel-music.ts';
import { constrainEditConfig } from '../reel-brief.ts';
import { preRollOf, timelineSelection, SUMMARY_PRE_ROLL_SECONDS } from './pre-roll.ts';
import { autoPickBestPlays } from './short-selection.ts';

export const SHORT_DRAFT_VERSION = 1;
export type ShortSettings = {
  selectedIds: string[];
  manualOrder?: boolean;
  variant: string | null;
  songId: string | null;
  songTitle: string | null;
  musicDecided: boolean;
  musicVolume: number;
  gameVolume: number;
  editConfig: EditConfig;
  phonkDefaults?: Pick<EditConfig, 'killEffect' | 'transition'> & { music: boolean };
};
type ShortDraft = ShortSettings & { version: typeof SHORT_DRAFT_VERSION; savedAt: number };

export function shortDraftKey(matchId: string): string {
  return `cliphub.short-draft.v1.${matchId}`;
}

/** The draft of a one-player 16:9 summary, apart from the Short of the same match. */
export function summaryDraftId(matchId: string): string {
  return `${matchId}.resumen`;
}

export function bestPlayIds(plays: readonly Play[], { edit, targetSeconds }: { edit: EditConfig; targetSeconds?: number }): string[] {
  const { recorded, positions } = timelineSelection(plays, { selectedIds: new Set(plays.map((play) => play.id)), preRollSeconds: preRollOf(edit) });
  const groups = recorded.map((cut, index) => {
    const members = plays.filter((play) => positions.get(play.id) === index + 1);
    const kills = members.reduce((total, play) => total + play.kills, 0);
    const score = Math.max(...members.map((play) => play.personalScore ?? play.score ?? -1));
    return { members, candidate: { ...cut, kills, score, personalScore: score } };
  });
  const picked = autoPickBestPlays(groups.map((group) => group.candidate), {
    victimReplay: !edit.deathReel && edit.victimReplay === true,
    victimReplaySpeed: edit.victimReplaySpeed,
    targetSeconds,
  });
  return groups.filter((group) => picked.has(group.candidate.id)).flatMap((group) => group.members.map((play) => play.id));
}

type DefaultShortOptions = {
  deathPlays?: Play[];
  /** The auto pick fills this length; a Short is one minute. */
  targetSeconds?: number;
  /** A one-player summary: every play, in plan order, at the summary pre-roll. */
  summary?: boolean;
};

/** A player without kills but with deaths opens a death reel of the deaths that fit the target. */
export function defaultShortSettings(plays: Play[], { deathPlays = [], targetSeconds, summary = false }: DefaultShortOptions = {}): ShortSettings {
  const deathReel = !summary && plays.length === 0 && deathPlays.length > 0;
  return {
    selectedIds: summary ? plays.map((play) => play.id) : [...autoPickBestPlays(deathReel ? deathPlays : plays, { targetSeconds })],
    variant: null, songId: null, songTitle: null, musicDecided: false,
    musicVolume: MUSIC_VOLUME_DEFAULT_PERCENT, gameVolume: GAME_VOLUME_DEFAULT_PERCENT,
    // A new Short starts with the centered kill feed; reopened versions keep their own choice.
    editConfig: constrainEditConfig({ ...DEFAULT_EDIT_CONFIG, format: 'short-9x16', centeredKillfeed: true, ...(deathReel ? { deathReel } : {}), ...(summary ? { preRollSeconds: SUMMARY_PRE_ROLL_SECONDS } : {}) }),
  };
}

const musicPresets = {
  'phonk-edit': { songId: 'pressao-do-grave', songTitle: 'Pressão do Grave', transition: 'zoom-whip' },
  'redline-cinema': { songId: 'tropa-na-bruma', songTitle: 'Tropa na Bruma', transition: 'cut' },
  redline: { songId: 'tropa-na-bruma', songTitle: 'Tropa na Bruma', transition: 'cut' },
} as const;

export function isParallax(variant: string | null) {
  return variant === 'parallax' || variant === 'parallax-soft' || variant === 'parallax-max';
}

function musicPreset(variant: string | null) {
  if (isParallax(variant)) return musicPresets['redline-cinema'];
  return variant === 'phonk-edit' || variant === 'redline' || variant === 'redline-cinema' ? musicPresets[variant] : null;
}

export function shortPresetSettings(current: ShortSettings, variant: string | null): Partial<ShortSettings> {
  if (current.variant === variant || (isParallax(current.variant) && isParallax(variant))) return { variant };
  const old = musicPreset(current.variant);
  const preset = musicPreset(variant);
  const defaults = current.phonkDefaults;
  const editConfig = { ...current.editConfig };
  const patch: Partial<ShortSettings> = { variant };
  if (old && defaults) {
    if (editConfig.killEffect === 'velocity') editConfig.killEffect = defaults.killEffect;
    if (editConfig.transition === old.transition) editConfig.transition = defaults.transition;
    patch.editConfig = editConfig;
    patch.phonkDefaults = undefined;
    if (defaults.music && current.songId === old.songId && current.musicVolume === 65 && current.gameVolume === 70) {
      Object.assign(patch, {
        songId: null, songTitle: null, musicDecided: false,
        musicVolume: MUSIC_VOLUME_DEFAULT_PERCENT, gameVolume: GAME_VOLUME_DEFAULT_PERCENT,
      });
    }
  }
  if (!preset) return patch;
  const music = patch.musicDecided === false || (!current.musicDecided && !current.songId);
  patch.phonkDefaults = { killEffect: editConfig.killEffect, transition: editConfig.transition, music };
  if (editConfig.killEffect === DEFAULT_EDIT_CONFIG.killEffect || (preset.transition === 'cut' && editConfig.killEffect !== 'clean')) {
    editConfig.killEffect = 'velocity';
  }
  if (preset.transition === 'cut' || editConfig.transition === DEFAULT_EDIT_CONFIG.transition) editConfig.transition = preset.transition;
  return {
    ...patch, editConfig,
    ...(music ? {
      songId: preset.songId, songTitle: preset.songTitle, musicDecided: true, musicVolume: 65, gameVolume: 70,
    } : {}),
  };
}

function nonemptyString(value: unknown): string | null {
  return typeof value === 'string' && value.trim() !== '' ? value : null;
}

function volume(value: unknown, min: number, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) && value >= min && value <= 100 ? value : fallback;
}

/** Storage is untyped. Keep valid decisions even when none of the selected plays still exist. */
export function parseShortDraft(raw: unknown, validPlayIds: ReadonlySet<string>): ShortSettings | null {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return null;
  const draft = raw as Record<string, unknown>;
  if (draft.version !== SHORT_DRAFT_VERSION || !Array.isArray(draft.selectedIds)) return null;
  const selectedIds = [...new Set(draft.selectedIds.filter((id): id is string => typeof id === 'string' && validPlayIds.has(id)))];
  const songId = nonemptyString(draft.songId);
  const songTitle = nonemptyString(draft.songTitle);
  const completeSong = songId !== null && songTitle !== null;
  const musicDecided = draft.musicDecided === true && (completeSong || (songId === null && songTitle === null));
  // Full Demo snapshots have their own persistence and must never enter a Short request.
  const rawEdit = typeof draft.editConfig === 'object' && draft.editConfig !== null && !Array.isArray(draft.editConfig)
    ? { ...draft.editConfig } as Record<string, unknown> : {};
  delete rawEdit.fullDemo;
  const editConfig = constrainEditConfig(coerceEditConfig({ ...rawEdit, format: 'short-9x16' }));
  const defaults = musicPreset(nonemptyString(draft.variant)) && typeof draft.phonkDefaults === 'object'
    ? draft.phonkDefaults : null;
  const previous = coerceEditConfig(defaults ?? {});
  return {
    ...(draft.manualOrder === true ? { manualOrder: true } : {}),
    ...(defaults ? { phonkDefaults: {
      killEffect: previous.killEffect, transition: previous.transition, music: 'music' in defaults && defaults.music === true,
    } } : {}),
    selectedIds, variant: nonemptyString(draft.variant),
    songId: musicDecided && completeSong ? songId : null,
    songTitle: musicDecided && completeSong ? songTitle : null,
    musicDecided,
    musicVolume: volume(draft.musicVolume, MUSIC_VOLUME_MIN_PERCENT, MUSIC_VOLUME_DEFAULT_PERCENT),
    gameVolume: volume(draft.gameVolume, 0, GAME_VOLUME_DEFAULT_PERCENT),
    editConfig,
  };
}

export function loadShortDraft(matchId: string, validPlayIds: ReadonlySet<string>): ShortSettings | null {
  try {
    const raw = window.sessionStorage.getItem(shortDraftKey(matchId));
    return raw === null ? null : parseShortDraft(JSON.parse(raw), validPlayIds);
  } catch {
    return null;
  }
}

export function saveShortDraft(matchId: string, settings: ShortSettings & { estimatedSeconds?: number }): boolean {
  try {
    const draft: ShortDraft = { ...settings, version: SHORT_DRAFT_VERSION, savedAt: Date.now() };
    writeDraft(window.sessionStorage, { key: shortDraftKey(matchId), data: draft });
    return true;
  } catch {
    // Editing remains available when storage is full or disabled.
    return false;
  }
}

export function clearShortDraft(matchId: string): void {
  try {
    window.sessionStorage.removeItem(shortDraftKey(matchId));
  } catch {
    // Storage is optional; the in-memory reset still applies.
  }
}
