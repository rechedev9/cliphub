import type { EncounterRecord, FaceitMatchDetails } from '../faceit/types';

export interface IndexedEncounterMatch {
  matchId: string;
  userId: string;
  date: number;
  map: string;
  score: string;
  userWon: boolean;
  participants: Array<{
    playerId: string;
    relation: 'teammate' | 'opponent';
  }>;
}

export interface WidepeekDb {
  getCachedMatch(matchId: string): Promise<FaceitMatchDetails | null>;
  putCachedMatch(match: FaceitMatchDetails): Promise<void>;
  getIndexedMatchIds(userId: string): Promise<Set<string>>;
  putIndexedEncounterMatch(entry: IndexedEncounterMatch): Promise<void>;
  getEncountersForPlayers(
    userId: string,
    playerIds: string[],
    maxMatches?: number,
  ): Promise<Map<string, EncounterRecord[]>>;
  countIndexedMatches(userId: string): Promise<number>;
  pruneIndexedMatches(userId: string, keepLimit: number): Promise<void>;
  clearUserEncounters(userId: string): Promise<void>;
}

const DB_NAME = 'widepeek_db_v1';
const DB_VERSION = 1;
const STORE_MATCHES = 'finished_matches';
const STORE_ENCOUNTERS = 'encounter_matches';

export class MemoryWidepeekDb implements WidepeekDb {
  private readonly matches = new Map<string, FaceitMatchDetails>();
  private readonly encounters = new Map<string, IndexedEncounterMatch>();

  async getCachedMatch(matchId: string): Promise<FaceitMatchDetails | null> {
    return this.matches.get(matchId) ?? null;
  }

  async putCachedMatch(match: FaceitMatchDetails): Promise<void> {
    this.matches.set(match.id, match);
  }

  async getIndexedMatchIds(userId: string): Promise<Set<string>> {
    const ids = new Set<string>();
    for (const entry of this.encounters.values()) {
      if (entry.userId === userId) {
        ids.add(entry.matchId);
      }
    }
    return ids;
  }

  async putIndexedEncounterMatch(entry: IndexedEncounterMatch): Promise<void> {
    this.encounters.set(`${entry.userId}:${entry.matchId}`, entry);
  }

  async getEncountersForPlayers(
    userId: string,
    playerIds: string[],
    maxMatches = 200,
  ): Promise<Map<string, EncounterRecord[]>> {
    const wanted = new Set(playerIds);
    const result = new Map<string, EncounterRecord[]>();
    for (const id of playerIds) {
      result.set(id, []);
    }
    const entries = [...this.encounters.values()]
      .filter((item) => item.userId === userId)
      .sort((a, b) => b.date - a.date)
      .slice(0, maxMatches);

    for (const entry of entries) {
      for (const participant of entry.participants) {
        if (!wanted.has(participant.playerId)) {
          continue;
        }
        result.get(participant.playerId)?.push({
          matchId: entry.matchId,
          date: entry.date,
          map: entry.map,
          relation: participant.relation,
          userWon: entry.userWon,
          score: entry.score,
        });
      }
    }
    return result;
  }

  async countIndexedMatches(userId: string): Promise<number> {
    let count = 0;
    for (const entry of this.encounters.values()) {
      if (entry.userId === userId) {
        count += 1;
      }
    }
    return count;
  }

  async pruneIndexedMatches(userId: string, keepLimit: number): Promise<void> {
    const entries = [...this.encounters.values()]
      .filter((item) => item.userId === userId)
      .sort((a, b) => b.date - a.date);
    for (const stale of entries.slice(keepLimit)) {
      this.encounters.delete(`${userId}:${stale.matchId}`);
    }
  }

  async clearUserEncounters(userId: string): Promise<void> {
    for (const [key, entry] of this.encounters.entries()) {
      if (entry.userId === userId) {
        this.encounters.delete(key);
      }
    }
  }
}

function idbRequest<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('IndexedDB request failed'));
  });
}

function idbTransactionDone(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error('IndexedDB transaction failed'));
    tx.onabort = () => reject(tx.error ?? new Error('IndexedDB transaction aborted'));
  });
}

export class IndexedDbWidepeekDb implements WidepeekDb {
  private dbPromise: Promise<IDBDatabase> | null = null;

  private open(): Promise<IDBDatabase> {
    if (this.dbPromise) {
      return this.dbPromise;
    }
    this.dbPromise = new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_MATCHES)) {
          db.createObjectStore(STORE_MATCHES, { keyPath: 'id' });
        }
        if (!db.objectStoreNames.contains(STORE_ENCOUNTERS)) {
          const store = db.createObjectStore(STORE_ENCOUNTERS, { keyPath: 'key' });
          store.createIndex('by_user', 'userId', { unique: false });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error ?? new Error('Failed to open Widepeek IndexedDB'));
    });
    return this.dbPromise;
  }

  async getCachedMatch(matchId: string): Promise<FaceitMatchDetails | null> {
    const db = await this.open();
    const tx = db.transaction(STORE_MATCHES, 'readonly');
    const result = await idbRequest(tx.objectStore(STORE_MATCHES).get(matchId));
    return (result as FaceitMatchDetails | undefined) ?? null;
  }

  async putCachedMatch(match: FaceitMatchDetails): Promise<void> {
    const db = await this.open();
    const tx = db.transaction(STORE_MATCHES, 'readwrite');
    tx.objectStore(STORE_MATCHES).put(match);
    await idbTransactionDone(tx);
  }

  private async listUserEntries(userId: string): Promise<Array<IndexedEncounterMatch & { key: string }>> {
    const db = await this.open();
    const tx = db.transaction(STORE_ENCOUNTERS, 'readonly');
    const index = tx.objectStore(STORE_ENCOUNTERS).index('by_user');
    const rows = await idbRequest(index.getAll(IDBKeyRange.only(userId)));
    return (rows as Array<IndexedEncounterMatch & { key: string }>) ?? [];
  }

  async getIndexedMatchIds(userId: string): Promise<Set<string>> {
    const rows = await this.listUserEntries(userId);
    return new Set(rows.map((r) => r.matchId));
  }

  async putIndexedEncounterMatch(entry: IndexedEncounterMatch): Promise<void> {
    const db = await this.open();
    const tx = db.transaction(STORE_ENCOUNTERS, 'readwrite');
    tx.objectStore(STORE_ENCOUNTERS).put({
      ...entry,
      key: `${entry.userId}:${entry.matchId}`,
    });
    await idbTransactionDone(tx);
  }

  async getEncountersForPlayers(
    userId: string,
    playerIds: string[],
    maxMatches = 200,
  ): Promise<Map<string, EncounterRecord[]>> {
    const wanted = new Set(playerIds);
    const result = new Map<string, EncounterRecord[]>();
    for (const id of playerIds) {
      result.set(id, []);
    }
    const rows = (await this.listUserEntries(userId))
      .sort((a, b) => b.date - a.date)
      .slice(0, maxMatches);
    for (const entry of rows) {
      for (const participant of entry.participants) {
        if (!wanted.has(participant.playerId)) {
          continue;
        }
        result.get(participant.playerId)?.push({
          matchId: entry.matchId,
          date: entry.date,
          map: entry.map,
          relation: participant.relation,
          userWon: entry.userWon,
          score: entry.score,
        });
      }
    }
    return result;
  }

  async countIndexedMatches(userId: string): Promise<number> {
    const rows = await this.listUserEntries(userId);
    return rows.length;
  }

  async pruneIndexedMatches(userId: string, keepLimit: number): Promise<void> {
    const rows = (await this.listUserEntries(userId)).sort((a, b) => b.date - a.date);
    const stale = rows.slice(keepLimit);
    if (stale.length === 0) {
      return;
    }
    const db = await this.open();
    const tx = db.transaction(STORE_ENCOUNTERS, 'readwrite');
    const store = tx.objectStore(STORE_ENCOUNTERS);
    for (const item of stale) {
      store.delete(item.key);
    }
    await idbTransactionDone(tx);
  }

  async clearUserEncounters(userId: string): Promise<void> {
    const rows = await this.listUserEntries(userId);
    if (rows.length === 0) {
      return;
    }
    const db = await this.open();
    const tx = db.transaction(STORE_ENCOUNTERS, 'readwrite');
    const store = tx.objectStore(STORE_ENCOUNTERS);
    for (const item of rows) {
      store.delete(item.key);
    }
    await idbTransactionDone(tx);
  }
}

export function createWidepeekDb(): WidepeekDb {
  if (typeof indexedDB !== 'undefined') {
    return new IndexedDbWidepeekDb();
  }
  return new MemoryWidepeekDb();
}
