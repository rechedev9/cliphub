import { NextResponse } from 'next/server';
import { callOrchestrator, forwardError, orchestratorUrl, serviceUnavailable } from '../../../demos/_lib';
import { FACEIT_PLAYER_ID_RE } from '../../_lib';

export const runtime = 'nodejs';

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function stringOrUndefined(value: unknown): string | undefined {
  return typeof value === 'string' && value !== '' ? value : undefined;
}

function numberOrUndefined(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined;
}

function whitelistPlayer(raw: unknown): Record<string, unknown> | null {
  if (!isRecord(raw)) return null;
  const playerId = stringOrUndefined(raw.player_id);
  const nickname = stringOrUndefined(raw.nickname);
  if (playerId === undefined || nickname === undefined) return null;
  const out: Record<string, unknown> = { player_id: playerId, nickname };
  const steamId = stringOrUndefined(raw.steam_id64);
  if (steamId !== undefined) out.steam_id64 = steamId;
  const avatar = stringOrUndefined(raw.avatar);
  if (avatar !== undefined) out.avatar = avatar;
  const skillLevel = numberOrUndefined(raw.skill_level);
  if (skillLevel !== undefined) out.skill_level = skillLevel;
  const kills = numberOrUndefined(raw.kills);
  if (kills !== undefined) out.kills = kills;
  const deaths = numberOrUndefined(raw.deaths);
  if (deaths !== undefined) out.deaths = deaths;
  const assists = numberOrUndefined(raw.assists);
  if (assists !== undefined) out.assists = assists;
  const adr = numberOrUndefined(raw.adr);
  if (adr !== undefined) out.adr = adr;
  const kd = numberOrUndefined(raw.kd);
  if (kd !== undefined) out.kd = kd;
  const hsPct = numberOrUndefined(raw.hs_pct);
  if (hsPct !== undefined) out.hs_pct = hsPct;
  return out;
}

function whitelistTeam(raw: unknown): Record<string, unknown> | null {
  if (!isRecord(raw)) return null;
  const key = stringOrUndefined(raw.key);
  const name = stringOrUndefined(raw.name);
  if (key === undefined || name === undefined || !Array.isArray(raw.players)) return null;
  const players = raw.players.map(whitelistPlayer).filter((player) => player !== null);
  const out: Record<string, unknown> = { key, name, players };
  const score = numberOrUndefined(raw.score);
  if (score !== undefined) out.score = score;
  if (raw.won === true) out.won = true;
  return out;
}

function whitelistMatchRoom(raw: unknown): Record<string, unknown> | null {
  if (!isRecord(raw)) return null;
  const id = stringOrUndefined(raw.id);
  const roomUrl = stringOrUndefined(raw.room_url);
  if (id === undefined || roomUrl === undefined || !Array.isArray(raw.teams)) return null;
  const teams = raw.teams.map(whitelistTeam).filter((team) => team !== null);
  const demoUrls = Array.isArray(raw.demo_resource_urls)
    ? raw.demo_resource_urls.filter((entry): entry is string => typeof entry === 'string' && entry !== '')
    : [];
  const out: Record<string, unknown> = {
    id,
    room_url: roomUrl,
    demo_resource_urls: demoUrls,
    teams,
  };
  for (const field of ['game', 'region', 'competition', 'status', 'map', 'started_at', 'finished_at', 'demo_url'] as const) {
    const value = stringOrUndefined(raw[field]);
    if (value !== undefined) out[field] = value;
  }
  return out;
}

export async function GET(
  _request: Request,
  context: { params: Promise<{ roomId: string }> },
): Promise<Response> {
  const { roomId } = await context.params;
  if (!FACEIT_PLAYER_ID_RE.test(roomId)) {
    return NextResponse.json({ error: 'FACEIT match id is invalid' }, { status: 400 });
  }
  const res = await callOrchestrator(`${orchestratorUrl()}/api/faceit/matches/${encodeURIComponent(roomId)}`);
  if (res === null) return serviceUnavailable();
  if (!res.ok) return forwardError(res);

  const body: unknown = await res.json();
  const match = isRecord(body) ? whitelistMatchRoom(body.match) : null;
  if (match === null) {
    return NextResponse.json({ error: 'FACEIT match response is invalid' }, { status: 502 });
  }
  return NextResponse.json({ match }, { headers: { 'cache-control': 'no-store' } });
}
