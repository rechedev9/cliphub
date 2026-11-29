import { FACEIT_ENDPOINTS } from './endpoints.ts';
import type {
  FaceitGameDetails,
  FaceitMatchDetails,
  FaceitMatchFaction,
  FaceitMatchPlayer,
  FaceitPlayerMatchStatRow,
  FaceitUserProfile,
} from './types.ts';

export interface RequestQueueOptions {
  maxConcurrent: number;
  maxRetries: number;
  baseBackoffMs: number;
  fetchImpl?: typeof fetch;
  sleepImpl?: (ms: number) => Promise<void>;
}

interface CacheEntry<T> {
  value: T;
  expiresAt: number;
}

export const DEFAULT_QUEUE_OPTIONS: RequestQueueOptions = {
  maxConcurrent: 3,
  maxRetries: 3,
  baseBackoffMs: 700,
};

function defaultSleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' ? (value as Record<string, unknown>) : null;
}

function asString(value: unknown, fallback = ''): string {
  return typeof value === 'string' ? value : fallback;
}

function asNumber(value: unknown, fallback = 0): number {
  if (typeof value === 'number' && Number.isFinite(value)) {
    return value;
  }
  if (typeof value === 'string' && value.trim().length > 0) {
    const parsed = Number(value);
    if (Number.isFinite(parsed)) {
      return parsed;
    }
  }
  return fallback;
}

export function normalizeUserProfile(raw: unknown): FaceitUserProfile | null {
  const root = asRecord(raw);
  const payload = asRecord(root?.payload) ?? root;
  if (!payload) {
    return null;
  }
  const id = asString(payload.id) || asString(payload.guid) || asString(payload.player_id);
  const nickname = asString(payload.nickname);
  if (!id || !nickname) {
    return null;
  }
  const rawGames = asRecord(payload.games) ?? {};
  const games: Partial<Record<string, FaceitGameDetails>> = {};
  for (const [gameKey, gameVal] of Object.entries(rawGames)) {
    const g = asRecord(gameVal);
    if (!g) {
      continue;
    }
    games[gameKey] = {
      region: asString(g.region, 'EU'),
      game_id: asString(g.game_id, gameKey),
      skill_level: asNumber(g.skill_level, 0),
      faceit_elo: asNumber(g.faceit_elo, 0),
      game_player_id: asString(g.game_player_id) || asString(g.game_id),
      game_player_name: asString(g.game_player_name),
    };
  }
  return {
    id,
    nickname,
    avatar: asString(payload.avatar),
    country: asString(payload.country).toUpperCase(),
    games,
  };
}

function normalizeMatchPlayer(raw: unknown): FaceitMatchPlayer | null {
  const p = asRecord(raw);
  if (!p) {
    return null;
  }
  const id = asString(p.id) || asString(p.player_id);
  const nickname = asString(p.nickname);
  if (!id || !nickname) {
    return null;
  }
  const memberships = Array.isArray(p.memberships)
    ? p.memberships.filter((m): m is string => typeof m === 'string')
    : undefined;
  return {
    id,
    nickname,
    avatar: asString(p.avatar),
    country: asString(p.country).toUpperCase(),
    gameId: asString(p.gameId) || asString(p.game_player_id),
    gameName: asString(p.gameName) || asString(p.game_player_name),
    gameSkillLevel: asNumber(p.gameSkillLevel ?? p.game_skill_level, 0),
    elo: asNumber(p.elo, 0),
    partyId: asString(p.partyId) || asString(p.party_id) || undefined,
    memberships,
  };
}

function normalizeFaction(raw: unknown, fallbackId: string): FaceitMatchFaction {
  const f = asRecord(raw) ?? {};
  const rawRoster = Array.isArray(f.roster) ? f.roster : [];
  const roster = rawRoster
    .map(normalizeMatchPlayer)
    .filter((item): item is FaceitMatchPlayer => item !== null);
  const rawStats = asRecord(f.stats);
  const rawSkill = asRecord(rawStats?.skillLevel);
  const rawRange = asRecord(rawSkill?.range);
  return {
    id: asString(f.id, fallbackId),
    name: asString(f.name, fallbackId),
    avatar: asString(f.avatar) || undefined,
    leader: asString(f.leader),
    roster,
    stats: rawStats
      ? {
          winProbability: asNumber(rawStats.winProbability, 0) || undefined,
          rating: asNumber(rawStats.rating, 0) || undefined,
          skillLevel: rawSkill
            ? {
                average: asNumber(rawSkill.average, 0) || undefined,
                range: rawRange
                  ? {
                      min: asNumber(rawRange.min, 0) || undefined,
                      max: asNumber(rawRange.max, 0) || undefined,
                    }
                  : undefined,
              }
            : undefined,
        }
      : undefined,
  };
}

export function normalizeMatchDetails(raw: unknown): FaceitMatchDetails | null {
  const root = asRecord(raw);
  const payload = asRecord(root?.payload) ?? root;
  if (!payload) {
    return null;
  }
  const id = asString(payload.id) || asString(payload.match_id);
  const game = asString(payload.game).toLowerCase();
  if (!id || !game) {
    return null;
  }
  const teams = asRecord(payload.teams) ?? {};
  const rawDemos = payload.demoURLs ?? payload.demo_url;
  const demoUrls = Array.isArray(rawDemos)
    ? rawDemos.filter((u): u is string => typeof u === 'string' && u.startsWith('http'))
    : undefined;
  return {
    id,
    game,
    region: asString(payload.region, 'EU'),
    status: asString(payload.status, '').toUpperCase(),
    state: asString(payload.state, '').toUpperCase() || undefined,
    competitionType: asString(payload.competitionType) || asString(payload.competition_type) || undefined,
    competitionName: asString(payload.competitionName) || asString(payload.competition_name) || undefined,
    calculateElo: typeof payload.calculateElo === 'boolean' ? payload.calculateElo : undefined,
    demoUrls,
    teams: {
      faction1: normalizeFaction(teams.faction1, 'faction1'),
      faction2: normalizeFaction(teams.faction2, 'faction2'),
    },
    voting: asRecord(payload.voting) as FaceitMatchDetails['voting'],
    results: Array.isArray(payload.results)
      ? (payload.results as FaceitMatchDetails['results'])
      : undefined,
    createdAt: asString(payload.createdAt) || undefined,
    startedAt: asString(payload.startedAt) || undefined,
    finishedAt: asString(payload.finishedAt) || undefined,
  };
}

export function parseChallengerCutoff(raw: unknown): number | null {
  const root = asRecord(raw);
  const payload = asRecord(root?.payload) ?? root;
  if (!payload) {
    return null;
  }
  let items: unknown[] = [];
  if (Array.isArray(payload.items)) {
    items = payload.items;
  } else if (Array.isArray(root?.payload)) {
    items = root.payload;
  }
  const first = asRecord(items[0]);
  if (!first) {
    return null;
  }
  const elo = asNumber(first.elo ?? first.faceit_elo, 0);
  return elo > 2000 ? elo : null;
}

export function parseLifetimeMatches(raw: unknown): number | null {
  const root = asRecord(raw);
  const payload = asRecord(root?.payload) ?? root;
  const lifetime = asRecord(payload?.lifetime) ?? payload;
  if (!lifetime) {
    return null;
  }
  const rawVal = lifetime.m1 ?? lifetime.Matches ?? lifetime.matches;
  const num = asNumber(rawVal, -1);
  return num >= 0 ? Math.round(num) : null;
}

export class FaceitClient {
  private readonly options: RequestQueueOptions;
  private readonly fetchImpl: typeof fetch;
  private readonly sleepImpl: (ms: number) => Promise<void>;
  private readonly inFlight = new Map<string, Promise<unknown>>();
  private readonly cache = new Map<string, CacheEntry<unknown>>();
  private readonly pendingQueue: Array<() => void> = [];
  private activeCount = 0;

  constructor(options: Partial<RequestQueueOptions> = {}) {
    this.options = { ...DEFAULT_QUEUE_OPTIONS, ...options };
    this.fetchImpl = this.options.fetchImpl ?? ((input, init) => fetch(input, init));
    this.sleepImpl = this.options.sleepImpl ?? defaultSleep;
  }

  private async acquireSlot(): Promise<void> {
    if (this.activeCount < this.options.maxConcurrent) {
      this.activeCount += 1;
      return;
    }
    await new Promise<void>((resolve) => {
      this.pendingQueue.push(() => {
        this.activeCount += 1;
        resolve();
      });
    });
  }

  private releaseSlot(): void {
    this.activeCount = Math.max(0, this.activeCount - 1);
    const next = this.pendingQueue.shift();
    if (next) {
      next();
    }
  }

  async fetchJson<T>(url: string, ttlMs: number, bypassCache = false): Promise<T | null> {
    const now = Date.now();
    if (!bypassCache && ttlMs > 0) {
      const cached = this.cache.get(url);
      if (cached && cached.expiresAt > now) {
        return cached.value as T;
      }
    }

    const existing = this.inFlight.get(url);
    if (existing) {
      return (await existing) as T | null;
    }

    const task = this.executeWithRetry<T>(url, ttlMs);
    this.inFlight.set(url, task);
    try {
      return await task;
    } finally {
      this.inFlight.delete(url);
    }
  }

  private async executeWithRetry<T>(url: string, ttlMs: number): Promise<T | null> {
    await this.acquireSlot();
    try {
      for (let attempt = 0; attempt <= this.options.maxRetries; attempt += 1) {
        let response: Response;
        try {
          response = await this.fetchImpl(url, {
            method: 'GET',
            credentials: 'include',
            headers: {
              Accept: 'application/json',
            },
          });
        } catch {
          if (attempt === this.options.maxRetries) {
            return null;
          }
          await this.sleepImpl(this.options.baseBackoffMs * 2 ** attempt);
          continue;
        }

        if (response.status === 404 || response.status === 401 || response.status === 403) {
          return null;
        }

        if (response.status === 429 || response.status >= 500) {
          if (attempt === this.options.maxRetries) {
            return null;
          }
          const retryAfterHeader = response.headers.get('Retry-After');
          const retryAfterSec = retryAfterHeader ? Number(retryAfterHeader) : NaN;
          const waitMs =
            Number.isFinite(retryAfterSec) && retryAfterSec > 0
              ? Math.min(15000, retryAfterSec * 1000)
              : this.options.baseBackoffMs * 2 ** attempt;
          await this.sleepImpl(waitMs);
          continue;
        }

        if (!response.ok) {
          return null;
        }

        let parsed: T;
        try {
          parsed = (await response.json()) as T;
        } catch {
          return null;
        }
        if (ttlMs > 0) {
          this.cache.set(url, { value: parsed, expiresAt: Date.now() + ttlMs });
        }
        return parsed;
      }
      return null;
    } finally {
      this.releaseSlot();
    }
  }

  async getCurrentUser(): Promise<FaceitUserProfile | null> {
    const raw = await this.fetchJson<unknown>(FACEIT_ENDPOINTS.currentUser(), 120_000);
    return normalizeUserProfile(raw);
  }

  async getUserByNickname(nickname: string): Promise<FaceitUserProfile | null> {
    const raw = await this.fetchJson<unknown>(FACEIT_ENDPOINTS.userByNickname(nickname), 300_000);
    return normalizeUserProfile(raw);
  }

  async getUserById(playerId: string): Promise<FaceitUserProfile | null> {
    const raw = await this.fetchJson<unknown>(FACEIT_ENDPOINTS.userById(playerId), 300_000);
    return normalizeUserProfile(raw);
  }

  async getMatchDetails(matchId: string, bypassCache = false): Promise<FaceitMatchDetails | null> {
    const raw = await this.fetchJson<unknown>(
      FACEIT_ENDPOINTS.matchDetails(matchId),
      15_000,
      bypassCache,
    );
    return normalizeMatchDetails(raw);
  }

  async getRawPlayerMatchHistory(
    playerId: string,
    size = 30,
    page = 0,
  ): Promise<Array<Record<string, unknown>>> {
    const raw = await this.fetchJson<unknown>(
      FACEIT_ENDPOINTS.playerMatchHistory(playerId, size, page),
      300_000,
    );
    if (Array.isArray(raw)) {
      return raw.filter((item): item is Record<string, unknown> => Boolean(asRecord(item)));
    }
    const obj = asRecord(raw);
    if (Array.isArray(obj?.items)) {
      return obj.items.filter((item): item is Record<string, unknown> => Boolean(asRecord(item)));
    }
    return [];
  }

  async getChallengerCutoff(region: string): Promise<number | null> {
    const raw = await this.fetchJson<unknown>(FACEIT_ENDPOINTS.challengerCutoff(region), 1_800_000);
    return parseChallengerCutoff(raw);
  }

  async getPlayerLifetimeMatches(playerId: string): Promise<number | null> {
    const raw = await this.fetchJson<unknown>(
      FACEIT_ENDPOINTS.playerLifetimeStats(playerId),
      1_800_000,
    );
    return parseLifetimeMatches(raw);
  }

  clearCache(): void {
    this.cache.clear();
  }
}

export type HistoryRowParser = (raw: Record<string, unknown>) => FaceitPlayerMatchStatRow | null;
