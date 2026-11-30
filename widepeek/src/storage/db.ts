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
const DEFAULT_MAX_CACHED_MATCHES = 250;

function isQuotaError(error: unknown): boolean {
  if (!error || typeof error !== 'object') {
    return false;
  }
  const name = (error as { name?: unknown }).name;
  return name === 'QuotaExceededError' || name === 'NS_ERROR_DOM_QUOTA_REACHED';
}

function isInvalidStateError(error: unknown): boolean {
  if (!error || typeof error !== 'object') {
    return false;
  }
  return (error as { name?: unknown }).name === 'InvalidStateError';
}

export class MemoryWidepeekDb implements WidepeekDb {
  private readonly matches = new Map<string, FaceitMatchDetails>();
  private readonly encounters = new Map<string, IndexedEncounterMatch>();
  private readonly maxCachedMatches: number;

  constructor(maxCachedMatches = DEFAULT_MAX_CACHED_MATCHES) {
    this.maxCachedMatches = Math.max(1, maxCachedMatches);
  }

  async getCachedMatch(matchId: string): Promise<FaceitMatchDetails | null> {
    return this.matches.get(matchId) ?? null;
  }

  async putCachedMatch(match: FaceitMatchDetails): Promise<void> {
    if (this.matches.has(match.id)) {
      this.matches.delete(match.id);
    }
    this.matches.set(match.id, match);
    while (this.matches.size > this.maxCachedMatches) {
      const oldestKey = this.matches.keys().next().value;
      if (oldestKey === undefined) {
        break;
      }
      this.matches.delete(oldestKey);
    }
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

export interface IndexedDbOptions {
  indexedDb?: IDBFactory | null;
  maxCachedMatches?: number;
}

export class IndexedDbWidepeekDb implements WidepeekDb {
  private readonly idbFactory: IDBFactory | null;
  private readonly maxCachedMatches: number;
  private readonly fallback: MemoryWidepeekDb;
  private dbPromise: Promise<IDBDatabase> | null = null;

  constructor(options: IndexedDbOptions = {}) {
    if ('indexedDb' in options) {
      this.idbFactory = options.indexedDb ?? null;
    } else {
      this.idbFactory = typeof indexedDB !== 'undefined' ? indexedDB : null;
    }
    this.maxCachedMatches = Math.max(1, options.maxCachedMatches ?? DEFAULT_MAX_CACHED_MATCHES);
    this.fallback = new MemoryWidepeekDb(this.maxCachedMatches);
  }

  private open(): Promise<IDBDatabase> {
    const factory = this.idbFactory;
    if (!factory) {
      return Promise.reject(new Error('IndexedDB unavailable'));
    }
    if (this.dbPromise) {
      return this.dbPromise;
    }
    const pending = new Promise<IDBDatabase>((resolve, reject) => {
      let settled = false;
      let req: IDBOpenDBRequest;
      try {
        req = factory.open(DB_NAME, DB_VERSION);
      } catch (err) {
        if (this.dbPromise === pending) {
          this.dbPromise = null;
        }
        reject(err instanceof Error ? err : new Error('Failed to open Widepeek IndexedDB'));
        return;
      }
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
      req.onblocked = () => {
        if (settled) {
          return;
        }
        settled = true;
        if (this.dbPromise === pending) {
          this.dbPromise = null;
        }
        reject(new Error('Widepeek IndexedDB open blocked'));
      };
      req.onsuccess = () => {
        const db = req.result;
        if (settled) {
          db.close();
          return;
        }
        settled = true;
        db.onversionchange = () => {
          db.close();
          if (this.dbPromise === pending) {
            this.dbPromise = null;
          }
        };
        db.onclose = () => {
          if (this.dbPromise === pending) {
            this.dbPromise = null;
          }
        };
        resolve(db);
      };
      req.onerror = () => {
        if (settled) {
          return;
        }
        settled = true;
        if (this.dbPromise === pending) {
          this.dbPromise = null;
        }
        reject(req.error ?? new Error('Failed to open Widepeek IndexedDB'));
      };
    });
    this.dbPromise = pending;
    return pending;
  }

  private async withDb<T>(
    op: (db: IDBDatabase) => Promise<T>,
    fallbackOp: () => Promise<T>,
  ): Promise<T> {
    try {
      const db = await this.open();
      try {
        return await op(db);
      } catch (err) {
        if (isInvalidStateError(err)) {
          this.dbPromise = null;
          const reopened = await this.open();
          return await op(reopened);
        }
        throw err;
      }
    } catch {
      return fallbackOp();
    }
  }

  private async clearMatchCacheStore(db: IDBDatabase): Promise<void> {
    const tx = db.transaction(STORE_MATCHES, 'readwrite');
    tx.objectStore(STORE_MATCHES).clear();
    await idbTransactionDone(tx);
  }

  private async pruneMatchCache(db: IDBDatabase): Promise<void> {
    const countTx = db.transaction(STORE_MATCHES, 'readonly');
    const keys = await idbRequest(countTx.objectStore(STORE_MATCHES).getAllKeys());
    if (keys.length <= this.maxCachedMatches) {
      return;
    }
    const excess = keys.length - this.maxCachedMatches;
    const delTx = db.transaction(STORE_MATCHES, 'readwrite');
    const store = delTx.objectStore(STORE_MATCHES);
    for (let i = 0; i < excess; i += 1) {
      store.delete(keys[i]);
    }
    await idbTransactionDone(delTx);
  }

  async getCachedMatch(matchId: string): Promise<FaceitMatchDetails | null> {
    return this.withDb(
      async (db) => {
        const tx = db.transaction(STORE_MATCHES, 'readonly');
        const result = await idbRequest(tx.objectStore(STORE_MATCHES).get(matchId));
        return (result as FaceitMatchDetails | undefined) ?? null;
      },
      () => this.fallback.getCachedMatch(matchId),
    );
  }

  async putCachedMatch(match: FaceitMatchDetails): Promise<void> {
    await this.withDb(
      async (db) => {
        try {
          const tx = db.transaction(STORE_MATCHES, 'readwrite');
          tx.objectStore(STORE_MATCHES).put(match);
          await idbTransactionDone(tx);
          await this.pruneMatchCache(db);
        } catch (err) {
          if (!isQuotaError(err)) {
            throw err;
          }
          try {
            await this.clearMatchCacheStore(db);
            const retryTx = db.transaction(STORE_MATCHES, 'readwrite');
            retryTx.objectStore(STORE_MATCHES).put(match);
            await idbTransactionDone(retryTx);
          } catch {
            return;
          }
        }
      },
      () => this.fallback.putCachedMatch(match),
    );
  }

  private async listUserEntries(
    db: IDBDatabase,
    userId: string,
  ): Promise<Array<IndexedEncounterMatch & { key: string }>> {
    const tx = db.transaction(STORE_ENCOUNTERS, 'readonly');
    const index = tx.objectStore(STORE_ENCOUNTERS).index('by_user');
    const rows = await idbRequest(index.getAll(IDBKeyRange.only(userId)));
    return (rows as Array<IndexedEncounterMatch & { key: string }>) ?? [];
  }

  async getIndexedMatchIds(userId: string): Promise<Set<string>> {
    return this.withDb(
      async (db) => {
        const rows = await this.listUserEntries(db, userId);
        return new Set(rows.map((r) => r.matchId));
      },
      () => this.fallback.getIndexedMatchIds(userId),
    );
  }

  async putIndexedEncounterMatch(entry: IndexedEncounterMatch): Promise<void> {
    await this.withDb(
      async (db) => {
        const record = {
          ...entry,
          key: `${entry.userId}:${entry.matchId}`,
        };
        try {
          const tx = db.transaction(STORE_ENCOUNTERS, 'readwrite');
          tx.objectStore(STORE_ENCOUNTERS).put(record);
          await idbTransactionDone(tx);
        } catch (err) {
          if (!isQuotaError(err)) {
            throw err;
          }
          await this.clearMatchCacheStore(db);
          const retryTx = db.transaction(STORE_ENCOUNTERS, 'readwrite');
          retryTx.objectStore(STORE_ENCOUNTERS).put(record);
          await idbTransactionDone(retryTx);
        }
      },
      () => this.fallback.putIndexedEncounterMatch(entry),
    );
  }

  async getEncountersForPlayers(
    userId: string,
    playerIds: string[],
    maxMatches = 200,
  ): Promise<Map<string, EncounterRecord[]>> {
    return this.withDb(
      async (db) => {
        const wanted = new Set(playerIds);
        const result = new Map<string, EncounterRecord[]>();
        for (const id of playerIds) {
          result.set(id, []);
        }
        const rows = (await this.listUserEntries(db, userId))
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
      },
      () => this.fallback.getEncountersForPlayers(userId, playerIds, maxMatches),
    );
  }

  async countIndexedMatches(userId: string): Promise<number> {
    return this.withDb(
      async (db) => {
        const rows = await this.listUserEntries(db, userId);
        return rows.length;
      },
      () => this.fallback.countIndexedMatches(userId),
    );
  }

  async pruneIndexedMatches(userId: string, keepLimit: number): Promise<void> {
    await this.withDb(
      async (db) => {
        const rows = (await this.listUserEntries(db, userId)).sort((a, b) => b.date - a.date);
        const stale = rows.slice(keepLimit);
        if (stale.length === 0) {
          return;
        }
        const tx = db.transaction(STORE_ENCOUNTERS, 'readwrite');
        const store = tx.objectStore(STORE_ENCOUNTERS);
        for (const item of stale) {
          store.delete(item.key);
        }
        await idbTransactionDone(tx);
      },
      () => this.fallback.pruneIndexedMatches(userId, keepLimit),
    );
  }

  async clearUserEncounters(userId: string): Promise<void> {
    await this.withDb(
      async (db) => {
        const rows = await this.listUserEntries(db, userId);
        if (rows.length === 0) {
          return;
        }
        const tx = db.transaction(STORE_ENCOUNTERS, 'readwrite');
        const store = tx.objectStore(STORE_ENCOUNTERS);
        for (const item of rows) {
          store.delete(item.key);
        }
        await idbTransactionDone(tx);
      },
      () => this.fallback.clearUserEncounters(userId),
    );
  }
}

export function createWidepeekDb(): WidepeekDb {
  if (typeof indexedDB !== 'undefined') {
    return new IndexedDbWidepeekDb();
  }
  return new MemoryWidepeekDb();
}
