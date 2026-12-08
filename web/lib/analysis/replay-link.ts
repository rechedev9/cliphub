import type { Play } from '../api/types.ts';
import { TEAM_FOCUS_QUERY, teamFocusFromQuery, writeTeamFocus } from '../replay/player-focus.ts';
import { writeTramo } from '../replay/tramo.ts';
import type { Tramo } from '../replay/tramo.ts';
import { ZONE_MARKS_MAX, ZONE_QUERY } from '../replay/zone-marks.ts';

export type JobReplayTarget = {
  jobId: string;
  round: number;
  fromTick?: number;
  toTick?: number;
  steamId?: string;
};

/** One round to replay, optionally starting at a tick. */
export type ReplayRef = { matchId: string; round: number; tick?: number };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** Long playlists are cut so the URL stays well under browser limits. */
export const REPLAY_MAX_REFS = 200;

/** The replay page with these rounds in its strip, in order. */
export function replayHref(refs: readonly ReplayRef[], title?: string): string {
  const params = new URLSearchParams();
  for (const ref of refs.slice(0, REPLAY_MAX_REFS)) {
    params.append('r', ref.tick === undefined ? `${ref.matchId}:${ref.round}` : `${ref.matchId}:${ref.round}:${Math.round(ref.tick)}`);
  }
  if (title) params.set('t', title);
  return `/replay?${params.toString()}`;
}

/** The replay page with these rounds and a player in focus, named by SteamID64 since slots change between demos. */
export function focusedReplayHref(options: { refs: readonly ReplayRef[]; title?: string; steamId: string }): string {
  const [path = '/replay', query = ''] = replayHref(options.refs, options.title).split('?');
  return `${path}?${writeTeamFocus(query, [options.steamId])}`;
}

/** The same playlist opened with every round superposed (`s=1`). */
export function superposedReplayHref(refs: readonly ReplayRef[], title?: string): string {
  return `${replayHref(refs, title)}&s=1`;
}

/** What a finding's link opens: its rounds, and the zones, players (SteamID64) and tramo to show them with. */
export type FindingLink = { refs: readonly ReplayRef[]; title: string; zones?: readonly string[]; focus?: readonly string[]; tramo?: Tramo };

/** The playlist of a finding, the same link the MCP tools hand out as `studio_path`. */
export function findingHref(link: FindingLink): string {
  const params = new URLSearchParams(writeTeamFocus(replayHref(link.refs, link.title).slice('/replay?'.length), link.focus ?? []));
  for (const zone of (link.zones ?? []).slice(0, ZONE_MARKS_MAX)) params.append(ZONE_QUERY, zone);
  const query = link.tramo === undefined ? params.toString() : writeTramo(params.toString(), link.tramo);
  return `/replay?${query}`;
}

/** Reads the refs back; malformed entries are dropped. */
export function parseReplayRefs(query: Pick<URLSearchParams, 'getAll'>): ReplayRef[] {
  const out: ReplayRef[] = [];
  for (const raw of query.getAll('r').slice(0, REPLAY_MAX_REFS)) {
    const [matchId = '', roundText = '', tickText] = raw.split(':');
    const round = Number(roundText);
    if (!UUID.test(matchId) || !Number.isInteger(round) || round < 1) continue;
    const tick = tickText === undefined ? undefined : Number(tickText);
    out.push(tick !== undefined && Number.isInteger(tick) && tick >= 0 ? { matchId, round, tick } : { matchId, round });
  }
  return out;
}

const STEAMID64 = /^\d{17}$/;

export function canPreviewPlay2D(play: Pick<Play, 'matchId' | 'round'>): boolean {
  return UUID.test(play.matchId) && Number.isInteger(play.round) && play.round >= 1;
}

export function playReplayHref(
  play: Pick<Play, 'matchId' | 'round' | 'tickStart' | 'tickEnd' | 'player' | 'focusSteamId'>,
): string {
  const params = new URLSearchParams({
    jobId: play.matchId,
    round: String(play.round),
  });
  if (play.tickStart !== undefined && Number.isInteger(play.tickStart) && play.tickStart >= 0) {
    params.set('fromTick', String(play.tickStart));
  }
  if (play.tickEnd !== undefined && Number.isInteger(play.tickEnd) && play.tickEnd >= 0) {
    params.set('toTick', String(play.tickEnd));
  }
  const steamId = play.player?.steamId ?? play.focusSteamId;
  if (steamId !== undefined && STEAMID64.test(steamId)) {
    params.set(TEAM_FOCUS_QUERY, steamId);
  }
  return `/replay?${params.toString()}`;
}

function nonNegativeIntParam(raw: string | null): number | undefined {
  if (raw === null || !/^\d{1,9}$/.test(raw)) return undefined;
  const value = Number(raw);
  return Number.isInteger(value) && value >= 0 ? value : undefined;
}

export function parseJobReplayQuery(
  query: Pick<URLSearchParams, 'get' | 'getAll'>,
): JobReplayTarget | null {
  const jobId = query.get('jobId');
  if (jobId === null || !UUID.test(jobId)) return null;
  const roundRaw = query.get('round');
  let round = 1;
  if (roundRaw !== null) {
    const parsed = Number(roundRaw);
    if (!Number.isInteger(parsed) || parsed < 1) return null;
    round = parsed;
  }
  const fromTick = nonNegativeIntParam(query.get('fromTick') ?? query.get('tick'));
  const toTick = nonNegativeIntParam(query.get('toTick'));
  const focus = teamFocusFromQuery(query);
  const playerParam = query.get('player') ?? query.get('steamId');
  const steamId = focus[0] ?? (playerParam !== null && STEAMID64.test(playerParam) ? playerParam : undefined);
  return {
    jobId,
    round,
    ...(fromTick !== undefined ? { fromTick } : {}),
    ...(toTick !== undefined ? { toTick } : {}),
    ...(steamId !== undefined ? { steamId } : {}),
  };
}
