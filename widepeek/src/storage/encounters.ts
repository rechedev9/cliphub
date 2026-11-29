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
  private syncPromise: Promise<EncountersIndexStatus> | null = null;

  constructor(db: WidepeekDb, source: EncountersDataSource) {
    this.db = db;
    this.source = source;
  }

  async getStatus(userId: string | null, targetMatches: number): Promise<EncountersIndexStatus> {
    const indexedMatches = userId ? await this.db.countIndexedMatches(userId) : 0;
    this.status = {
      ...this.status,
      userId,
      targetMatches,
      indexedMatches,
    };
    return { ...this.status };
  }

  async syncForUser(
    userId: string,
    targetMatches: number,
    force = false,
  ): Promise<EncountersIndexStatus> {
    if (this.syncPromise) {
      return this.syncPromise;
    }
    const now = Date.now();
    if (
      !force &&
      this.status.userId === userId &&
      this.status.lastSyncedAt &&
      now - this.status.lastSyncedAt < 180_000 &&
      this.status.targetMatches === targetMatches
    ) {
      return this.getStatus(userId, targetMatches);
    }

    this.syncPromise = this.runSync(userId, targetMatches);
    try {
      return await this.syncPromise;
    } finally {
      this.syncPromise = null;
    }
  }

  private async runSync(userId: string, targetMatches: number): Promise<EncountersIndexStatus> {
    this.status = {
      ...this.status,
      userId,
      targetMatches,
      syncing: true,
    };
    try {
      const existingIds = await this.db.getIndexedMatchIds(userId);
      const historyRows: FaceitPlayerMatchStatRow[] = [];
      const pageSize = 50;
      const totalPages = Math.ceil(targetMatches / pageSize);
      for (let page = 0; page < totalPages; page += 1) {
        const batch = await this.source.getPlayerHistory(userId, pageSize, page);
        if (batch.length === 0) {
          break;
        }
        historyRows.push(...batch);
        if (batch.length < pageSize) {
          break;
        }
      }

      const capped = historyRows.slice(0, targetMatches);
      for (const row of capped) {
        if (existingIds.has(row.matchId)) {
          continue;
        }
        let match = await this.db.getCachedMatch(row.matchId);
        if (!match) {
          match = await this.source.getMatchDetails(row.matchId);
          if (match && match.game === 'cs2' && match.status === 'FINISHED') {
            await this.db.putCachedMatch(match);
          }
        }
        if (!match || match.game !== 'cs2') {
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
      }

      await this.db.pruneIndexedMatches(userId, targetMatches);
      const indexedMatches = await this.db.countIndexedMatches(userId);
      this.status = {
        userId,
        indexedMatches,
        targetMatches,
        lastSyncedAt: Date.now(),
        syncing: false,
      };
      return { ...this.status };
    } catch {
      const indexedMatches = await this.db.countIndexedMatches(userId);
      this.status = {
        ...this.status,
        userId,
        indexedMatches,
        targetMatches,
        syncing: false,
      };
      return { ...this.status };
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
