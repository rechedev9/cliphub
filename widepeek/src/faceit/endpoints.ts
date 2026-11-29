export const FACEIT_API_BASE = 'https://api.faceit.com';

export const CS2_ACTIVE_MAPS = [
  'de_mirage',
  'de_inferno',
  'de_nuke',
  'de_ancient',
  'de_anubis',
  'de_dust2',
  'de_train',
  'de_cache',
  'de_overpass',
  'de_vertigo',
] as const;

export const CS2_MAP_LABELS: Record<string, string> = {
  de_mirage: 'Mirage',
  de_inferno: 'Inferno',
  de_nuke: 'Nuke',
  de_ancient: 'Ancient',
  de_anubis: 'Anubis',
  de_dust2: 'Dust2',
  de_train: 'Train',
  de_cache: 'Cache',
  de_overpass: 'Overpass',
  de_vertigo: 'Vertigo',
};

export const FACEIT_EU_SERVERS = [
  'Germany',
  'Netherlands',
  'France',
  'Sweden',
  'UK',
  'Finland',
  'Poland',
  'Moscow',
  'Kazakhstan',
  'Novosibirsk',
  'Vladivostok',
  'Yekaterinburg',
  'EU',
  'NA',
  'SA',
] as const;

export const FACEIT_ENDPOINTS = {
  currentUser: (): string => `${FACEIT_API_BASE}/users/v1/sessions/me`,
  userByNickname: (nickname: string): string =>
    `${FACEIT_API_BASE}/users/v1/nicknames/${encodeURIComponent(nickname)}`,
  userById: (playerId: string): string =>
    `${FACEIT_API_BASE}/users/v1/users/${encodeURIComponent(playerId)}`,
  matchDetails: (matchId: string): string =>
    `${FACEIT_API_BASE}/match/v2/match/${encodeURIComponent(matchId)}`,
  playerMatchHistory: (playerId: string, size: number, page = 0): string => {
    const safeSize = Number.isFinite(size) ? Math.max(1, Math.min(100, Math.trunc(size))) : 30;
    const safePage = Number.isFinite(page) ? Math.max(0, Math.min(100, Math.trunc(page))) : 0;
    return `${FACEIT_API_BASE}/stats/v1/stats/time/users/${encodeURIComponent(playerId)}/games/cs2?size=${safeSize}&page=${safePage}`;
  },
  playerLifetimeStats: (playerId: string): string =>
    `${FACEIT_API_BASE}/stats/v1/stats/users/${encodeURIComponent(playerId)}/games/cs2`,
  challengerCutoff: (region: string): string =>
    `${FACEIT_API_BASE}/ranking/v1/globalranking/cs2/${encodeURIComponent(region)}?limit=1&position=1000`,
  playerRegionRank: (region: string, playerId: string): string =>
    `${FACEIT_API_BASE}/ranking/v1/globalranking/cs2/${encodeURIComponent(region)}/player/${encodeURIComponent(playerId)}`,
} as const;
