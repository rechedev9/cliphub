import type {
  EncounterSummary,
  EncountersIndexStatus,
  FaceitMatchDetails,
  FaceitPlayerMatchStatRow,
} from '../faceit/types';
import type { IndexedEncounterMatch, WidepeekDb } from './db';

export interface EncountersDataSource {
  getPlayerHistory(playerId: string, size: number, page: number): Promise<FaceitPlayerMatchStatRow[]>;
  getMatchDetails(matchId: string): Promise<FaceitMatchDetails | null>;
}

export function extractEncounterParticipants(
  userId: string,
  match: FaceitMatchDetails,
): IndexedEncounterMatch['participants'] {
  const f1Ids = new Set(match.teams.faction1.roster.map((p) => p.id));
  const f2Ids = new Set(match.teams.faction2.roster.map((p) => p.id));
  const userInF1 = f1Ids.has(userId);
  const userInF2 = f2Ids.has(userId);
  if (!userInF1 && !userInF2) {
    return [];
  }
  const teammates = userInF1 ? f1Ids : f2Ids;
  const opponents = userInF1 ? f2Ids : f1Ids;
  const participants: IndexedEncounterMatch['participants'] = [];
  for (const id of teammates) {
    if (id !== userId) {
      participants.push({ playerId: id, relation: 'teammate' });
    }
  }
  for (const id of opponents) {
    if (id !== userId) {
      participants.push({ playerId: id, relation: 'opponent' });
    }
  }
  return participants;
}

export class EncountersIndexer {
  private readonly db: WidepeekDb;
  private readonly source: EncountersDataSource;
  private status: EncountersIndexStatus = {
    userId: null,
    indexedMatches: 0,
    targetMatches: 100,
    lastSyncedAt: null,
    syncing: false,
  };
  private readonly lastSuccessByKey = new Map<string, number>();
  private activeSync: {
    userId: string;
    targetMatches: number;
    promise: Promise<EncountersIndexStatus>;
  } | null = null;

  constructor(db: WidepeekDb, source: EncountersDataSource) {
    this.db = db;
    this.source = source;
  }

  async getStatus(userId: string | null, targetMatches: number): Promise<EncountersIndexStatus> {
    let indexedMatches = 0;
    if (userId) {
      try {
        indexedMatches = await this.db.countIndexedMatches(userId);
      } catch {
        indexedMatches = this.status.userId === userId ? this.status.indexedMatches : 0;
      }
    }
    const syncKey = userId ? `${userId}:${targetMatches}` : null;
    this.status = {
      ...this.status,
      userId,
      targetMatches,
      indexedMatches,
      lastSyncedAt: syncKey ? (this.lastSuccessByKey.get(syncKey) ?? null) : null,
    };
    return { ...this.status };
  }

  async syncForUser(
    userId: string,
    targetMatches: number,
    force = false,
  ): Promise<EncountersIndexStatus> {
    while (this.activeSync) {
      if (
        !force &&
        this.activeSync.userId === userId &&
        this.activeSync.targetMatches === targetMatches
      ) {
        return this.activeSync.promise;
      }
      await this.activeSync.promise.catch(() => {});
    }

    const syncKey = `${userId}:${targetMatches}`;
    const lastOk = this.lastSuccessByKey.get(syncKey);
    if (!force && lastOk !== undefined && Date.now() - lastOk < 180_000) {
      return this.getStatus(userId, targetMatches);
    }

    const promise = this.runSync(userId, targetMatches);
    this.activeSync = { userId, targetMatches, promise };
    try {
      return await promise;
    } finally {
      if (this.activeSync?.promise === promise) {
        this.activeSync = null;
      }
    }
  }

  private async runSync(userId: string, targetMatches: number): Promise<EncountersIndexStatus> {
    const syncKey = `${userId}:${targetMatches}`;
    this.status = {
      userId,
      indexedMatches: this.status.userId === userId ? this.status.indexedMatches : 0,
      targetMatches,
      lastSyncedAt: this.lastSuccessByKey.get(syncKey) ?? null,
      syncing: true,
    };
    try {
      const existingIds = await this.db.getIndexedMatchIds(userId);
      const historyRows: FaceitPlayerMatchStatRow[] = [];
      const pageSize = 50;
      const maxPages = Math.max(1, Math.ceil(targetMatches / pageSize) * 3);
      let hadPageError = false;
      for (let page = 0; page < maxPages && historyRows.length < targetMatches; page += 1) {
        try {
          const batch = await this.source.getPlayerHistory(userId, pageSize, page);
          if (batch.length === 0) {
            break;
          }
          historyRows.push(...batch);
        } catch {
          hadPageError = true;
          break;
        }
      }

      const capped = historyRows.slice(0, targetMatches);
      let hadMatchError = false;
      for (const row of capped) {
        if (existingIds.has(row.matchId)) {
          continue;
        }
        try {
          let match = await this.db.getCachedMatch(row.matchId);
          if (!match) {
            match = await this.source.getMatchDetails(row.matchId);
            if (match && match.game === 'cs2' && match.status === 'FINISHED') {
              await this.db.putCachedMatch(match);
            }
          }
          if (!match || match.game !== 'cs2' || match.status !== 'FINISHED') {
            continue;
          }
          const participants = extractEncounterParticipants(userId, match);
          if (participants.length === 0) {
            continue;
          }
          await this.db.putIndexedEncounterMatch({
            matchId: row.matchId,
            userId,
            date: row.date,
            map: row.map,
            score: row.score,
            userWon: row.won,
            participants,
          });
          existingIds.add(row.matchId);
        } catch {
          hadMatchError = true;
        }
      }

      await this.db.pruneIndexedMatches(userId, targetMatches);
      const indexedMatches = await this.db.countIndexedMatches(userId);
      const completedAt =
        !hadPageError && !hadMatchError
          ? Date.now()
          : (this.lastSuccessByKey.get(syncKey) ?? null);
      if (!hadPageError && !hadMatchError && completedAt !== null) {
        this.lastSuccessByKey.set(syncKey, completedAt);
      }
      this.status = {
        userId,
        indexedMatches,
        targetMatches,
        lastSyncedAt: completedAt,
        syncing: false,
      };
      return { ...this.status };
    } catch {
      let indexedMatches = this.status.userId === userId ? this.status.indexedMatches : 0;
      try {
        indexedMatches = await this.db.countIndexedMatches(userId);
      } catch {
      }
      this.status = {
        userId,
        indexedMatches,
        targetMatches,
        lastSyncedAt: this.lastSuccessByKey.get(syncKey) ?? null,
        syncing: false,
      };
      return { ...this.status };
    } finally {
      this.status = { ...this.status, syncing: false };
    }
  }

  async lookupLobby(
    userId: string,
    playerIds: string[],
    targetMatches: number,
  ): Promise<Record<string, EncounterSummary>> {
    const rawMap = await this.db.getEncountersForPlayers(userId, playerIds, targetMatches);
    const out: Record<string, EncounterSummary> = {};
    for (const [playerId, matches] of rawMap.entries()) {
      if (matches.length === 0) {
        continue;
      }
      let asTeammate = 0;
      let asOpponent = 0;
      let winsWith = 0;
      let winsAgainst = 0;
      for (const m of matches) {
        if (m.relation === 'teammate') {
          asTeammate += 1;
          if (m.userWon) {
            winsWith += 1;
          }
        } else {
          asOpponent += 1;
          if (m.userWon) {
            winsAgainst += 1;
          }
        }
      }
      out[playerId] = {
        playerId,
        total: matches.length,
        asTeammate,
        asOpponent,
        winsWith,
        winsAgainst,
        matches,
      };
    }
    return out;
  }
}
