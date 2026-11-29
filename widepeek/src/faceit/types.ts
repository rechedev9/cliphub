export type FaceitRegion = 'EU' | 'NA' | 'SA' | 'SEA' | 'OCE' | string;

export interface FaceitGameDetails {
  region: FaceitRegion;
  game_id: string;
  skill_level: number;
  faceit_elo: number;
  game_player_id: string;
  game_player_name: string;
}

export interface FaceitUserProfile {
  id: string;
  nickname: string;
  avatar: string;
  country: string;
  games: Partial<Record<string, FaceitGameDetails>>;
}

export interface FaceitMatchPlayer {
  id: string;
  nickname: string;
  avatar: string;
  country: string;
  gameId: string;
  gameName: string;
  gameSkillLevel: number;
  elo: number;
  partyId?: string;
  memberships?: string[];
}

export interface FaceitMatchFaction {
  id: string;
  name: string;
  avatar?: string;
  leader: string;
  roster: FaceitMatchPlayer[];
  stats?: {
    winProbability?: number;
    rating?: number;
    skillLevel?: {
      average?: number;
      range?: { min?: number; max?: number };
    };
  };
}

export interface FaceitVotingEntity {
  guid: string;
  name: string;
  class_name?: string;
  image_sm?: string;
  image_lg?: string;
}

export interface FaceitMatchVoting {
  map?: {
    entities?: FaceitVotingEntity[];
    pick?: string[];
  };
  location?: {
    entities?: FaceitVotingEntity[];
    pick?: string[];
  };
  voted_entity_types?: string[];
}

export interface FaceitMatchDetails {
  id: string;
  game: string;
  region: FaceitRegion;
  status: string;
  state?: string;
  competitionType?: string;
  competitionName?: string;
  calculateElo?: boolean;
  demoUrls?: string[];
  teams: {
    faction1: FaceitMatchFaction;
    faction2: FaceitMatchFaction;
  };
  voting?: FaceitMatchVoting;
  results?: Array<{
    winner: string;
    factions: Record<string, { score: number }>;
  }>;
  createdAt?: string;
  startedAt?: string;
  finishedAt?: string;
}

export interface FaceitPlayerMatchStatRow {
  matchId: string;
  competitionId?: string;
  game: string;
  gameMode?: string;
  map: string;
  date: number;
  elo?: number;
  won: boolean;
  kills: number;
  deaths: number;
  assists: number;
  headshots: number;
  headshotPct: number;
  krRatio: number;
  kdRatio: number;
  adr: number;
  rounds: number;
  score: string;
  teamId?: string;
}

export interface PlayerRecentSummary {
  playerId: string;
  matchesCount: number;
  totalMatches: number | null;
  winRate: number;
  avgKills: number;
  avgDeaths: number;
  avgAssists: number;
  kdRatio: number;
  krRatio: number;
  hsPct: number;
  adr: number;
  streakType: 'W' | 'L' | null;
  streakCount: number;
  recentResults: boolean[];
  mapStats: Record<string, PlayerMapSummary>;
  lastMatchEloDelta: number | null;
  isLowMatchesSmurf: boolean;
}

export interface PlayerMapSummary {
  map: string;
  matches: number;
  wins: number;
  winRate: number;
  kdRatio: number;
  adr: number;
  hsPct: number;
}

export interface TeamMapVetoStat {
  map: string;
  faction1Matches: number;
  faction1WinRate: number | null;
  faction2Matches: number;
  faction2WinRate: number | null;
  f1MostPlayed: boolean;
  f2MostPlayed: boolean;
  f1LeastPlayed: boolean;
  f2LeastPlayed: boolean;
  smartHint: 'ban' | 'pick' | null;
}

export interface TeamRecentStatsSummary {
  avgWinRate: number;
  avgKd: number;
  avgKr: number;
  avgAdr: number;
  totalMatches: number;
  avgSkillLevel: number;
}

export interface TeamEloSummary {
  faction1Total: number;
  faction1Avg: number;
  faction2Total: number;
  faction2Avg: number;
  faction1WinGain: number;
  faction1LossDrop: number;
  faction2WinGain: number;
  faction2LossDrop: number;
  faction1WinProb: number;
  faction2WinProb: number;
}

export interface StackGroup {
  partyId: string;
  faction: 'faction1' | 'faction2';
  playerIds: string[];
  colorIndex: number;
  size: number;
}

export interface EncounterRecord {
  matchId: string;
  date: number;
  map: string;
  relation: 'teammate' | 'opponent';
  userWon: boolean;
  score: string;
}

export interface EncounterSummary {
  playerId: string;
  total: number;
  asTeammate: number;
  asOpponent: number;
  winsWith: number;
  winsAgainst: number;
  matches: EncounterRecord[];
}

export interface EncountersIndexStatus {
  userId: string | null;
  indexedMatches: number;
  targetMatches: number;
  lastSyncedAt: number | null;
  syncing: boolean;
}
