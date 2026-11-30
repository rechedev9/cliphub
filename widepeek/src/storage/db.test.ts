import assert from 'node:assert/strict';
import { test } from 'node:test';

import type { FaceitMatchDetails } from '../faceit/types.ts';
import { IndexedDbWidepeekDb, MemoryWidepeekDb } from './db.ts';

function makeMatch(id: string): FaceitMatchDetails {
  return {
    id,
    game: 'cs2',
    region: 'EU',
    status: 'FINISHED',
    teams: {
      faction1: { id: 'f1', name: 'A', leader: 'u1', roster: [] },
      faction2: { id: 'f2', name: 'B', leader: 'u2', roster: [] },
    },
  };
}

interface FakeObjectStoreState {
  keyPath: string;
  rows: Map<string, Record<string, unknown>>;
  indexes: Map<string, string>;
}

function makeFakeIdbFactory(config: {
  failOpens?: number;
  blockOpen?: boolean;
  failQuotaOnMatchPut?: boolean;
}): {
  factory: IDBFactory;
  openCount: () => number;
  triggerVersionChange: () => void;
  triggerClose: () => void;
  getMatchKeys: () => string[];
} {
  let opens = 0;
  let remainingOpenFailures = config.failOpens ?? 0;
  let quotaFailuresRemaining = config.failQuotaOnMatchPut ? 1 : 0;
  const stores = new Map<string, FakeObjectStoreState>();
  let activeDb: {
    onversionchange: ((ev: IDBVersionChangeEvent) => void) | null;
    onclose: ((ev: Event) => void) | null;
    closed: boolean;
  } | null = null;

  const createRequest = <T>(run: () => T): IDBRequest<T> => {
    const req = {
      result: undefined as unknown as T,
      error: null as DOMException | null,
      onsuccess: null as ((ev: Event) => void) | null,
      onerror: null as ((ev: Event) => void) | null,
    };
    queueMicrotask(() => {
      try {
        req.result = run();
        req.onsuccess?.({} as Event);
      } catch (err) {
        req.error = err as DOMException;
        req.onerror?.({} as Event);
      }
    });
    return req as unknown as IDBRequest<T>;
  };

  const factory = {
    open(_name: string, _version?: number): IDBOpenDBRequest {
      opens += 1;
      const req = {
        result: undefined as unknown as IDBDatabase,
        error: null as DOMException | null,
        onupgradeneeded: null as ((ev: IDBVersionChangeEvent) => void) | null,
        onsuccess: null as ((ev: Event) => void) | null,
        onerror: null as ((ev: Event) => void) | null,
        onblocked: null as ((ev: Event) => void) | null,
      };

      const dbState = {
        onversionchange: null as ((ev: IDBVersionChangeEvent) => void) | null,
        onclose: null as ((ev: Event) => void) | null,
        closed: false,
      };

      const db = {
        objectStoreNames: {
          contains: (name: string) => stores.has(name),
        },
        createObjectStore: (name: string, opts?: IDBObjectStoreParameters) => {
          const state: FakeObjectStoreState = {
            keyPath: typeof opts?.keyPath === 'string' ? opts.keyPath : 'id',
            rows: new Map(),
            indexes: new Map(),
          };
          stores.set(name, state);
          return {
            createIndex: (idxName: string, keyPath: string) => {
              state.indexes.set(idxName, keyPath);
              return {} as IDBIndex;
            },
          } as unknown as IDBObjectStore;
        },
        close: () => {
          dbState.closed = true;
        },
        set onversionchange(fn: ((ev: IDBVersionChangeEvent) => void) | null) {
          dbState.onversionchange = fn;
        },
        get onversionchange() {
          return dbState.onversionchange;
        },
        set onclose(fn: ((ev: Event) => void) | null) {
          dbState.onclose = fn;
        },
        get onclose() {
          return dbState.onclose;
        },
        transaction: (storeName: string) => {
          if (dbState.closed) {
            throw new DOMException('Connection closed', 'InvalidStateError');
          }
          const storeState = stores.get(storeName);
          if (!storeState) {
            throw new DOMException('Missing store', 'NotFoundError');
          }
          const tx = {
            error: null as DOMException | null,
            oncomplete: null as ((ev: Event) => void) | null,
            onerror: null as ((ev: Event) => void) | null,
            onabort: null as ((ev: Event) => void) | null,
            objectStore: () => ({
              get: (key: string) => createRequest(() => storeState.rows.get(key)),
              getAllKeys: () => createRequest(() => Array.from(storeState.rows.keys())),
              put: (val: Record<string, unknown>) => {
                if (storeName === 'finished_matches' && quotaFailuresRemaining > 0) {
                  quotaFailuresRemaining -= 1;
                  const err = new DOMException('Quota exceeded', 'QuotaExceededError');
                  tx.error = err;
                  queueMicrotask(() => tx.onerror?.({} as Event));
                  return {} as IDBRequest;
                }
                const key = String(val[storeState.keyPath]);
                storeState.rows.set(key, val);
                return {} as IDBRequest;
              },
              delete: (key: string) => {
                storeState.rows.delete(key);
                return {} as IDBRequest;
              },
              clear: () => {
                storeState.rows.clear();
                return {} as IDBRequest;
              },
              index: (idxName: string) => ({
                getAll: (range: IDBKeyRange) =>
                  createRequest(() => {
                    const field = storeState.indexes.get(idxName) ?? 'userId';
                    const target = (range as unknown as { lower: unknown }).lower;
                    return Array.from(storeState.rows.values()).filter(
                      (row) => row[field] === target,
                    );
                  }),
              }),
            }),
          };
          queueMicrotask(() => {
            if (!tx.error) {
              tx.oncomplete?.({} as Event);
            }
          });
          return tx as unknown as IDBTransaction;
        },
      } as unknown as IDBDatabase;

      queueMicrotask(() => {
        if (config.blockOpen) {
          req.onblocked?.({} as Event);
          return;
        }
        if (remainingOpenFailures > 0) {
          remainingOpenFailures -= 1;
          req.error = new DOMException('Private mode blocked IDB', 'InvalidStateError');
          req.onerror?.({} as Event);
          return;
        }
        req.result = db;
        activeDb = dbState;
        if (stores.size === 0) {
          req.onupgradeneeded?.({} as IDBVersionChangeEvent);
        }
        req.onsuccess?.({} as Event);
      });

      return req as unknown as IDBOpenDBRequest;
    },
  } as unknown as IDBFactory;

  return {
    factory,
    openCount: () => opens,
    triggerVersionChange: () => {
      activeDb?.onversionchange?.({} as IDBVersionChangeEvent);
    },
    triggerClose: () => {
      if (activeDb) {
        activeDb.closed = true;
        activeDb.onclose?.({} as Event);
      }
    },
    getMatchKeys: () => Array.from(stores.get('finished_matches')?.rows.keys() ?? []),
  };
}

test('MemoryWidepeekDb bounds cached matches and prunes user encounters cleanly', async () => {
  const db = new MemoryWidepeekDb(2);
  await db.putCachedMatch(makeMatch('m1'));
  await db.putCachedMatch(makeMatch('m2'));
  await db.putCachedMatch(makeMatch('m3'));

  assert.equal(await db.getCachedMatch('m1'), null);
  assert.equal((await db.getCachedMatch('m2'))?.id, 'm2');
  assert.equal((await db.getCachedMatch('m3'))?.id, 'm3');

  await db.putIndexedEncounterMatch({
    matchId: 'e1',
    userId: 'u1',
    date: 1000,
    map: 'de_mirage',
    score: '13 / 9',
    userWon: true,
    participants: [{ playerId: 'p1', relation: 'teammate' }],
  });
  await db.putIndexedEncounterMatch({
    matchId: 'e2',
    userId: 'u1',
    date: 2000,
    map: 'de_nuke',
    score: '13 / 10',
    userWon: true,
    participants: [{ playerId: 'p1', relation: 'opponent' }],
  });
  await db.pruneIndexedMatches('u1', 1);
  assert.equal(await db.countIndexedMatches('u1'), 1);
  const encounters = await db.getEncountersForPlayers('u1', ['p1'], 10);
  assert.equal(encounters.get('p1')?.[0]?.matchId, 'e2');
});

test('IndexedDbWidepeekDb falls back when IDB open fails or blocks and recovers on retry', async () => {
  const blocked = makeFakeIdbFactory({ blockOpen: true });
  const blockedDb = new IndexedDbWidepeekDb({ indexedDb: blocked.factory });
  await blockedDb.putCachedMatch(makeMatch('m-blocked'));
  assert.equal((await blockedDb.getCachedMatch('m-blocked'))?.id, 'm-blocked');

  const transient = makeFakeIdbFactory({ failOpens: 2 });
  const recoveringDb = new IndexedDbWidepeekDb({ indexedDb: transient.factory });
  await recoveringDb.putCachedMatch(makeMatch('m-mem'));
  assert.equal((await recoveringDb.getCachedMatch('m-mem'))?.id, 'm-mem');
  await recoveringDb.putCachedMatch(makeMatch('m-idb'));
  assert.equal((await recoveringDb.getCachedMatch('m-idb'))?.id, 'm-idb');
  assert.equal(transient.openCount(), 3);
});

test('IndexedDbWidepeekDb reopens after onversionchange or onclose and handles cache quota/eviction', async () => {
  const originalKeyRange = globalThis.IDBKeyRange;
  globalThis.IDBKeyRange = {
    only: (value: unknown) => ({ lower: value }) as IDBKeyRange,
  } as unknown as typeof IDBKeyRange;

  try {
    const fake = makeFakeIdbFactory({ failQuotaOnMatchPut: true });
    const db = new IndexedDbWidepeekDb({ indexedDb: fake.factory, maxCachedMatches: 2 });

    await db.putCachedMatch(makeMatch('m-quota'));
    assert.equal((await db.getCachedMatch('m-quota'))?.id, 'm-quota');

    await db.putCachedMatch(makeMatch('m2'));
    await db.putCachedMatch(makeMatch('m3'));
    assert.deepEqual(fake.getMatchKeys(), ['m2', 'm3']);

    fake.triggerVersionChange();
    await db.putIndexedEncounterMatch({
      matchId: 'enc-1',
      userId: 'u1',
      date: 5000,
      map: 'de_ancient',
      score: '13 / 11',
      userWon: true,
      participants: [{ playerId: 'ally', relation: 'teammate' }],
    });

    fake.triggerClose();
    assert.equal(await db.countIndexedMatches('u1'), 1);
    assert.equal(fake.openCount(), 3);
  } finally {
    globalThis.IDBKeyRange = originalKeyRange;
  }
});
