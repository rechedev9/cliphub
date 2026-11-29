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
  maxCacheEntries?: number;
  fetchImpl?: typeof fetch;
  sleepImpl?: (ms: number) => Promise<void>;
}

interface CacheEntry<T> {
  value: T;
  expiresAt: number;
}

const DEFAULT_MAX_CACHE_ENTRIES = 500;

export const DEFAULT_QUEUE_OPTIONS: RequestQueueOptions = {
  maxConcurrent: 3,
  maxRetries: 3,
  baseBackoffMs: 700,
  maxCacheEntries: DEFAULT_MAX_CACHE_ENTRIES,
};

export function isHttpsUrl(value: unknown): value is string {
  if (typeof value !== 'string') {
    return false;
  }
  const trimmed = value.trim();
  if (!trimmed) {
    return false;
  }
  try {
    return new URL(trimmed).protocol === 'https:';
  } catch {
    return false;
  }
}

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
    ? rawDemos.filter(isHttpsUrl).map((u) => u.trim())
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

function parseRawHistoryRows(raw: unknown): Array<Record<string, unknown>> | null {
  if (Array.isArray(raw)) {
    return raw.filter((item): item is Record<string, unknown> => Boolean(asRecord(item)));
  }
  const obj = asRecord(raw);
  if (Array.isArray(obj?.items)) {
    return obj.items.filter((item): item is Record<string, unknown> => Boolean(asRecord(item)));
  }
  return null;
}

function defaultJsonValidator<T>(raw: unknown): T | null {
  if (raw === null || typeof raw !== 'object') {
    return null;
  }
  if (!Array.isArray(raw)) {
    const rec = raw as Record<string, unknown>;
    if ('errors' in rec && !('payload' in rec)) {
      return null;
    }
    if (Object.keys(rec).length === 0) {
      return null;
    }
  }
  return raw as T;
}

type AttemptOutcome<T> = { kind: 'done'; value: T | null } | { kind: 'retry'; waitMs: number };

export class FaceitClient {
  private readonly options: RequestQueueOptions;
  private readonly maxCacheEntries: number;
  private readonly fetchImpl: typeof fetch;
  private readonly sleepImpl: (ms: number) => Promise<void>;
  private readonly inFlight = new Map<string, Promise<unknown>>();
  private readonly cache = new Map<string, CacheEntry<unknown>>();
  private readonly pendingQueue: Array<() => void> = [];
  private activeCount = 0;

  constructor(options: Partial<RequestQueueOptions> = {}) {
    this.options = { ...DEFAULT_QUEUE_OPTIONS, ...options };
    this.maxCacheEntries = Math.max(1, this.options.maxCacheEntries ?? DEFAULT_MAX_CACHE_ENTRIES);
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

  private setCache(url: string, value: unknown, ttlMs: number): void {
    const now = Date.now();
    for (const [key, entry] of this.cache.entries()) {
      if (entry.expiresAt <= now) {
        this.cache.delete(key);
      }
    }
    this.cache.delete(url);
    while (this.cache.size >= this.maxCacheEntries) {
      const oldestKey = this.cache.keys().next().value;
      if (oldestKey === undefined) {
        break;
      }
      this.cache.delete(oldestKey);
    }
    this.cache.set(url, { value, expiresAt: now + ttlMs });
  }

  async fetchJson<T>(
    url: string,
    ttlMs: number,
    bypassCache = false,
    parse?: (raw: unknown) => T | null,
  ): Promise<T | null> {
    const now = Date.now();
    if (!bypassCache && ttlMs > 0) {
      const cached = this.cache.get(url);
      if (cached) {
        if (cached.expiresAt > now) {
          return cached.value as T;
        }
        this.cache.delete(url);
      }
    }

    if (!bypassCache) {
      const existing = this.inFlight.get(url);
      if (existing) {
        return (await existing) as T | null;
      }
    }

    const validator = parse ?? defaultJsonValidator<T>;
    const task = this.executeWithRetry<T>(url, ttlMs, validator);
    this.inFlight.set(url, task);
    try {
      return await task;
    } finally {
      if (this.inFlight.get(url) === task) {
        this.inFlight.delete(url);
      }
    }
  }

  private async performAttempt<T>(
    url: string,
    ttlMs: number,
    attempt: number,
    validate: (raw: unknown) => T | null,
  ): Promise<AttemptOutcome<T>> {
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
        return { kind: 'done', value: null };
      }
      return { kind: 'retry', waitMs: this.options.baseBackoffMs * 2 ** attempt };
    }

    if (response.status === 404 || response.status === 401 || response.status === 403) {
      return { kind: 'done', value: null };
    }

    if (response.status === 429 || response.status >= 500) {
      if (attempt === this.options.maxRetries) {
        return { kind: 'done', value: null };
      }
      const retryAfterHeader = response.headers.get('Retry-After');
      const retryAfterSec = retryAfterHeader ? Number(retryAfterHeader) : NaN;
      const waitMs =
        Number.isFinite(retryAfterSec) && retryAfterSec > 0
          ? Math.min(15000, retryAfterSec * 1000)
          : this.options.baseBackoffMs * 2 ** attempt;
      return { kind: 'retry', waitMs };
    }

    if (!response.ok) {
      return { kind: 'done', value: null };
    }

    const contentType = response.headers.get('content-type')?.toLowerCase() ?? '';
    if (contentType && !contentType.includes('json') && !contentType.startsWith('text/plain')) {
      return { kind: 'done', value: null };
    }

    let parsedRaw: unknown;
    try {
      parsedRaw = await response.json();
    } catch {
      return { kind: 'done', value: null };
    }

    const validated = validate(parsedRaw);
    if (validated === null) {
      return { kind: 'done', value: null };
    }
    if (ttlMs > 0) {
      this.setCache(url, validated, ttlMs);
    }
    return { kind: 'done', value: validated };
  }

  private async executeWithRetry<T>(
    url: string,
    ttlMs: number,
    validate: (raw: unknown) => T | null,
  ): Promise<T | null> {
    for (let attempt = 0; attempt <= this.options.maxRetries; attempt += 1) {
      await this.acquireSlot();
      let outcome: AttemptOutcome<T>;
      try {
        outcome = await this.performAttempt(url, ttlMs, attempt, validate);
      } finally {
        this.releaseSlot();
      }
      if (outcome.kind === 'done') {
        return outcome.value;
      }
      await this.sleepImpl(outcome.waitMs);
    }
    return null;
  }

  async getCurrentUser(): Promise<FaceitUserProfile | null> {
    return this.fetchJson(FACEIT_ENDPOINTS.currentUser(), 120_000, false, normalizeUserProfile);
  }

  async getUserByNickname(nickname: string): Promise<FaceitUserProfile | null> {
    return this.fetchJson(
      FACEIT_ENDPOINTS.userByNickname(nickname),
      300_000,
      false,
      normalizeUserProfile,
    );
  }

  async getUserById(playerId: string): Promise<FaceitUserProfile | null> {
    return this.fetchJson(FACEIT_ENDPOINTS.userById(playerId), 300_000, false, normalizeUserProfile);
  }

  async getMatchDetails(matchId: string, bypassCache = false): Promise<FaceitMatchDetails | null> {
    return this.fetchJson(
      FACEIT_ENDPOINTS.matchDetails(matchId),
      15_000,
      bypassCache,
      normalizeMatchDetails,
    );
  }

  async getRawPlayerMatchHistory(
    playerId: string,
    size = 30,
    page = 0,
  ): Promise<Array<Record<string, unknown>>> {
    const rows = await this.fetchJson(
      FACEIT_ENDPOINTS.playerMatchHistory(playerId, size, page),
      300_000,
      false,
      parseRawHistoryRows,
    );
    return rows ?? [];
  }

  async getChallengerCutoff(region: string): Promise<number | null> {
    return this.fetchJson(
      FACEIT_ENDPOINTS.challengerCutoff(region),
      1_800_000,
      false,
      parseChallengerCutoff,
    );
  }

  async getPlayerLifetimeMatches(playerId: string): Promise<number | null> {
    return this.fetchJson(
      FACEIT_ENDPOINTS.playerLifetimeStats(playerId),
      1_800_000,
      false,
      parseLifetimeMatches,
    );
  }

  clearCache(): void {
    this.cache.clear();
  }
}

export type HistoryRowParser = (raw: Record<string, unknown>) => FaceitPlayerMatchStatRow | null;
