import type { Match, Play, PlaySide, DemoPlayer, PlayPlayer } from './types';
import { povPlayersLabel } from '../produce/multi-pov.ts';

/**
 * Minimal mirror of the killplan JSON (github.com/rechedev9/cliphub
 * internal/killplan) — only the fields the web client consumes. The Go schema is
 * richer; we read what we map to the UI and ignore the rest.
 */
export type KillPlan = {
  schema_version?: string;
  demo?: { map?: string; tickrate?: number; duration_ticks?: number };
  target?: { steamid64?: string; name_in_demo?: string; team_at_start?: string };
  stats?: { total_kills_target?: number };
  segments?: KillPlanSegment[];
};

type KillPlanSegment = {
  id: string;
  round: number;
  tick_start?: number;
  tick_end?: number;
  kills?: { tick?: number; weapon?: string; headshot?: boolean; clutch_vs?: number; killer?: { team_at_kill?: string }; victim?: { steamid64?: string } }[];
  utility?: { thrower?: { team_at_kill?: string } }[];
  /** Multi-POV plans only: the player the segment films. */
  pov?: { steamid64?: string; name_in_demo?: string };
};

/** The filmed players of a multi-POV plan, anchor first; empty for a single-POV plan. */
export function planPovPlayers(plan: KillPlan): PlayPlayer[] {
  const anchor = plan.target?.steamid64 ?? '';
  const players: PlayPlayer[] = [];
  const add = (steamId: string | undefined, name: string | undefined): void => {
    if (steamId && !players.some((p) => p.steamId === steamId)) players.push({ steamId, name: name || steamId });
  };
  add(anchor, plan.target?.name_in_demo);
  for (const segment of plan.segments ?? []) add(segment.pov?.steamid64, segment.pov?.name_in_demo);
  return players.length > 1 ? players : [];
}

/** Lowest individual-account SteamID64; bots and empty ids fall below it. */
const STEAMID64_ACCOUNT_BASE = 76561197960265728n;

function isPlayerSteamID(raw: string | undefined): boolean {
  if (!raw || !/^\d{17}$/.test(raw)) return false;
  return BigInt(raw) >= STEAMID64_ACCOUNT_BASE;
}

/**
 * Mirrors the recorder's choice (internal/recording victimReplayFor): a play gets
 * a replay when a real player other than the target died in it and the demo does
 * not end right after it.
 */
function hasVictimReplay(segment: KillPlanSegment, plan: KillPlan): boolean {
  const target = plan.target?.steamid64;
  const victim = (segment.kills ?? []).some((kill) => isPlayerSteamID(kill.victim?.steamid64) && kill.victim?.steamid64 !== target);
  const tickrate = plan.demo?.tickrate ?? 64;
  const duration = plan.demo?.duration_ticks;
  const reachesEnd = duration !== undefined && segment.tick_end !== undefined && segment.tick_end + tickrate >= duration;
  return victim && !reachesEnd;
}

/** Pretty CS2 map name: "de_inferno" → "Inferno". Falls back to the raw value. */
export function prettifyMap(raw: string): string {
  if (!raw) return raw;
  const stripped = raw.replace(/^(de|cs)_/, '');
  if (!stripped) return raw;
  return stripped
    .split('_')
    .map((part) => (part ? part[0].toUpperCase() + part.slice(1) : part))
    .join(' ');
}

/** Display weapon names; the parser emits engine ids like "ak47". */
const WEAPON_LABELS: Record<string, string> = {
  ak47: 'AK-47',
  m4a1: 'M4A4',
  m4a1_silencer: 'M4A1-S',
  m4a4: 'M4A4',
  awp: 'AWP',
  deagle: 'Desert Eagle',
  usp_silencer: 'USP-S',
  glock: 'Glock-18',
  hkp2000: 'P2000',
  ssg08: 'SSG 08',
  aug: 'AUG',
  sg556: 'SG 553',
  famas: 'FAMAS',
  galilar: 'Galil AR',
  mp9: 'MP9',
  mac10: 'MAC-10',
  mp7: 'MP7',
  ump45: 'UMP-45',
  p90: 'P90',
  bizon: 'PP-Bizon',
  nova: 'Nova',
  xm1014: 'XM1014',
  mag7: 'MAG-7',
  sawedoff: 'Sawed-Off',
  m249: 'M249',
  negev: 'Negev',
  fiveseven: 'Five-SeveN',
  tec9: 'Tec-9',
  cz75a: 'CZ75-Auto',
  p250: 'P250',
  revolver: 'R8 Revolver',
  elite: 'Dual Berettas',
  mp5sd: 'MP5-SD',
  scar20: 'SCAR-20',
  g3sg1: 'G3SG1',
  taser: 'Zeus x27',
  knife: 'Knife',
  hegrenade: 'HE Grenade',
  flashbang: 'Flashbang',
  smokegrenade: 'Smoke',
  molotov: 'Molotov',
  incgrenade: 'Incendiary',
  decoy: 'Decoy',
  c4: 'C4',
};

/** Pretty weapon label for an engine id, falling back to the raw value. */
export function prettifyWeapon(raw: string): string {
  if (!raw) return raw;
  return WEAPON_LABELS[raw.toLowerCase()] ?? raw;
}

/** Most-frequent weapon in a segment, prettified; undefined when no kills. */
function topWeapon(segment: KillPlanSegment): string | undefined {
  const counts = new Map<string, number>();
  for (const kill of segment.kills ?? []) {
    if (!kill.weapon) continue;
    counts.set(kill.weapon, (counts.get(kill.weapon) ?? 0) + 1);
  }
  let best: string | undefined;
  let bestCount = 0;
  for (const [weapon, count] of counts) {
    if (count > bestCount) {
      best = weapon;
      bestCount = count;
    }
  }
  return best ? prettifyWeapon(best) : undefined;
}

/** The player's side at the segment's first kill, else its first throw, as internal/moments reads it. */
function segmentSide(segment: KillPlanSegment): PlaySide | undefined {
  const team = segment.kills?.length ? segment.kills[0].killer?.team_at_kill : segment.utility?.[0]?.thrower?.team_at_kill;
  return team === 'CT' || team === 'T' ? team : undefined;
}

function segmentWeapons(segment: KillPlanSegment): string[] {
  const ids = (segment.kills ?? []).map((kill) => kill.weapon?.toLowerCase().replace(/^weapon_/, '') ?? '').filter(Boolean);
  return [...new Set(ids)];
}

/** One killplan segment → a UI Play. */
function segmentToPlay(jobId: string, segment: KillPlanSegment, plan: KillPlan): Play {
  const tickrate = plan.demo?.tickrate;
  const kills = segment.kills?.length ?? 0;
  const { tick_start: start, tick_end: end } = segment;
  const hasTicks = start !== undefined && Number.isFinite(start) && start >= 0
    && end !== undefined && Number.isFinite(end) && end > start;
  const timed = tickrate !== undefined && Number.isFinite(tickrate) && tickrate > 0 && hasTicks;
  const focusSteamId = segment.pov?.steamid64 ?? plan.target?.steamid64;
  return {
    id: segment.id,
    matchId: jobId,
    kind: 'highlight',
    round: segment.round,
    kills,
    weapon: topWeapon(segment),
    weapons: segmentWeapons(segment),
    label: `${kills}K · Ronda ${segment.round}`,
    ...(hasTicks ? { tickStart: start, tickEnd: end } : {}),
    ...(focusSteamId ? { focusSteamId } : {}),
    ...(timed ? { startSeconds: start / tickrate, endSeconds: end / tickrate } : {}),
    ...(timed ? withFirstKill(segment.kills?.[0]?.tick, tickrate) : {}),
    ...(segment.kills?.every((kill) => typeof kill.headshot === 'boolean') ? { headshots: segment.kills.filter((kill) => kill.headshot).length } : {}),
    ...withSide(segmentSide(segment)),
    ...withClutch(Math.max(0, ...(segment.kills ?? []).map((kill) => kill.clutch_vs ?? 0))),
    victimReplay: hasVictimReplay(segment, plan),
    ...withPlayer(segment, plan),
  };
}

function withPlayer(segment: KillPlanSegment, plan: KillPlan): Pick<Play, 'player'> {
  const players = planPovPlayers(plan);
  if (players.length === 0) return {};
  const steamId = segment.pov?.steamid64 ?? plan.target?.steamid64;
  const player = players.find((p) => p.steamId === steamId);
  return player ? { player } : {};
}

function withFirstKill(tick: number | undefined, tickrate: number): Pick<Play, 'firstKillSeconds'> {
  return tick !== undefined && Number.isFinite(tick) && tick >= 0 ? { firstKillSeconds: tick / tickrate } : {};
}

function withSide(side: PlaySide | undefined): Pick<Play, 'side'> {
  return side ? { side } : {};
}

function withClutch(clutchVs: number): Pick<Play, 'clutchVs'> {
  return clutchVs > 0 ? { clutchVs } : {};
}

/** Minimal mirror of GET /api/jobs/{id}/deaths (internal/moments, BuildDeaths). */
export type DeathMoments = {
  moments?: {
    segment_id: string;
    round: number;
    tick_start?: number;
    tick_end?: number;
    steamid64?: string;
    time_start_seconds?: number;
    time_end_seconds?: number;
    death?: { killer?: string; weapon?: string; headshot?: boolean };
  }[];
};

/** Death clips → Plays, in match order. */
export function deathMomentsToPlays(jobId: string, doc: DeathMoments): Play[] {
  return (doc.moments ?? []).map((moment): Play => {
    const { time_start_seconds: start, time_end_seconds: end, tick_start: tickStart, tick_end: tickEnd } = moment;
    const timed = start !== undefined && end !== undefined && Number.isFinite(start) && Number.isFinite(end) && start >= 0 && end > start;
    const hasTicks = tickStart !== undefined && tickEnd !== undefined && Number.isFinite(tickStart) && Number.isFinite(tickEnd) && tickStart >= 0 && tickEnd > tickStart;
    const weapon = moment.death?.weapon ? prettifyWeapon(moment.death.weapon) : undefined;
    return {
      id: moment.segment_id,
      matchId: jobId,
      kind: 'clean',
      round: moment.round,
      kills: 0,
      label: `Muerte · Ronda ${moment.round}`,
      ...(hasTicks ? { tickStart, tickEnd } : {}),
      ...(moment.steamid64 ? { focusSteamId: moment.steamid64 } : {}),
      ...(timed ? { startSeconds: start, endSeconds: end } : {}),
      death: { killer: moment.death?.killer || undefined, weapon, headshot: moment.death?.headshot === true },
    };
  });
}

/** All of a plan's segments → Plays for the given job. */
export function planToPlays(jobId: string, plan: KillPlan): Play[] {
  const seen = new Set<string>();
  return (plan.segments ?? []).flatMap((segment) => {
    const timelineKey = Number.isFinite(segment.tick_start) && Number.isFinite(segment.tick_end)
      ? `${segment.round}:${segment.tick_start}:${segment.tick_end}`
      : `id:${segment.id}`;
    if (seen.has(timelineKey)) return [];
    seen.add(timelineKey);
    return [segmentToPlay(jobId, segment, plan)];
  });
}

/**
 * killplan + the chosen player's roster row → a Match. The parser computes no
 * round score or MVPs, so score is "" and mvps is 0 (the UI hides empty score).
 * Stats come from the roster tally for the picked player.
 */
export function planToMatch(jobId: string, plan: KillPlan, player: DemoPlayer): Match {
  const plays = planToPlays(jobId, plan);
  const { kills, deaths, assists } = player;
  const match: Match = {
    id: jobId,
    map: prettifyMap(plan.demo?.map ?? ''),
    score: '',
    playedAt: new Date().toISOString(),
    stats: {
      kills,
      deaths,
      assists,
      mvps: player.mvps,
      kd: deaths ? Number((kills / deaths).toFixed(2)) : kills,
      rating: player.rating,
      adr: player.adr,
      kast: player.kast,
      hsPct: player.hsPct,
    },
    decentPlays: plays.length,
    source: 'upload',
  };
  // The chosen player's name (roster row, or the plan's target name it was
  // built from) titles the match; omit it when unknown so no blank label shows.
  const name = player.name || plan.target?.name_in_demo;
  if (name) match.player = name;
  const povPlayers = planPovPlayers(plan);
  if (povPlayers.length > 0) {
    match.povPlayers = povPlayers;
    match.player = povPlayersLabel(povPlayers.map((p) => p.name));
  }
  return match;
}
