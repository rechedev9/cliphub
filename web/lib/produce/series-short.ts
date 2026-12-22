import { api } from '@/lib/api';
import type { ApiClient } from '@/lib/api/client';
import { AUTO_SHORTS_MAX_LIMIT } from '@/lib/api/auto-shorts';
import type { EditConfig, Play, Preset } from '@/lib/api/types';
import { getBrandKit } from '@/lib/brand-kit';
import { getChannelStyle, hasShortChannelStyle } from '@/lib/channel-style';
import { constrainEditConfig, missingAffiliateCode, withPresetLimits } from '@/lib/reel-brief';
import { selectShortsFormat } from '@/lib/reel-format';
import { applyChannelStyleToShort } from '@/lib/produce/channel-style';
import { preRollOf, timelineSelection } from '@/lib/produce/pre-roll';
import { bestPlayIds, defaultShortSettings, loadShortDraft, type ShortSettings } from '@/lib/produce/short-draft';
import { estimatedSelectionSeconds, SHORT_TARGET_SECONDS } from '@/lib/produce/short-selection';

export type CreateVideoRequest = Parameters<ApiClient['createVideo']>[0];

export type SeriesShortPlan = {
  playCount: number;
  seconds: number;
  problem: string | null;
  request: CreateVideoRequest | null;
};

const SHORT_FORMAT = 'short-9x16';
const FULL_MUSIC_VOLUME = 100;

function shapeSettings(settings: ShortSettings, deathReel: boolean): EditConfig {
  return constrainEditConfig({ ...settings.editConfig, format: SHORT_FORMAT, deathReel });
}

async function styledDefaults(plays: Play[], deathPlays: Play[], presets: Preset[]): Promise<ShortSettings> {
  const base = defaultShortSettings(plays, { deathPlays, targetSeconds: SHORT_TARGET_SECONDS });
  const style = await getChannelStyle().catch(() => undefined);
  if (!style || !hasShortChannelStyle(style)) return base;
  const [songs, brandKit] = await Promise.all([api.listSongs().catch(() => []), getBrandKit().catch(() => undefined)]);
  const styled = applyChannelStyleToShort({ current: base, style, presets, songs, brandKit });
  const deathReel = base.editConfig.deathReel === true;
  const edit = shapeSettings(styled, deathReel);
  return { ...styled, selectedIds: bestPlayIds(deathReel ? deathPlays : plays, { edit, targetSeconds: SHORT_TARGET_SECONDS }) };
}

export async function planSeriesShort(jobId: string): Promise<SeriesShortPlan> {
  const [plays, deathPlays, presets] = await Promise.all([
    api.findClips(jobId),
    api.findDeathClips(jobId).catch(() => []),
    api.listPresets(),
  ]);
  const validIds = new Set([...plays, ...deathPlays].map((play) => play.id));
  const settings = loadShortDraft(jobId, validIds) ?? (await styledDefaults(plays, deathPlays, presets));
  const deathReel = deathPlays.length > 0 && (settings.editConfig.deathReel === true || plays.length === 0);
  const variant = selectShortsFormat(SHORT_FORMAT, settings.variant, presets).variant;
  const preset = presets.find((item) => item.name === variant) ?? null;
  const edit = withPresetLimits(shapeSettings(settings, deathReel), preset);
  const { selectedPlays, recorded } = timelineSelection(deathReel ? deathPlays : plays, {
    selectedIds: new Set(settings.selectedIds),
    preRollSeconds: preRollOf(edit),
    manual: settings.manualOrder,
  });
  const seconds = estimatedSelectionSeconds(selectedPlays, {
    victimReplay: edit.victimReplay === true,
    victimReplaySpeed: edit.victimReplaySpeed,
  });
  let problem: string | null = null;
  if (selectedPlays.length === 0) problem = 'No hay jugadas elegidas.';
  else if (preset === null) problem = 'No se pudieron cargar los estilos.';
  else if (missingAffiliateCode(edit)) problem = 'Falta tu código en «Banner afiliado».';
  else if (edit.separateShorts === true && selectedPlays.length > AUTO_SHORTS_MAX_LIMIT) {
    problem = `Máximo ${AUTO_SHORTS_MAX_LIMIT} Shorts por mapa.`;
  } else if (edit.separateShorts === true && recorded.length < selectedPlays.length) {
    problem = 'Hay jugadas que se unen al ampliar el inicio. Abre este mapa y quita las que se solapan.';
  }
  const { songId, musicVolume, gameVolume } = settings;
  const request: CreateVideoRequest | null = problem !== null || preset === null ? null : {
    matchId: jobId,
    playIds: selectedPlays.map((play) => play.id),
    mode: songId ? 'music' : 'clean',
    songId: songId ?? undefined,
    musicVolume: songId && musicVolume < FULL_MUSIC_VOLUME ? musicVolume / 100 : undefined,
    gameVolume: songId ? gameVolume / 100 : undefined,
    variant: preset.name,
    editConfig: edit,
  };
  return { playCount: selectedPlays.length, seconds, problem, request };
}
