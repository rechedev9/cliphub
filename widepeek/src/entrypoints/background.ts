import { defineBackground } from 'wxt/utils/define-background';
import { FaceitClient, isHttpsUrl } from '../faceit/client.ts';
import { normalizeMatchStatRow } from '../faceit/stats.ts';
import type { FaceitPlayerMatchStatRow } from '../faceit/types.ts';
import { getExtensionApi } from '../lib/ext-api.ts';
import type { WidepeekEnvelope, WidepeekMessage } from '../lib/messaging.ts';
import { createWidepeekDb } from '../storage/db.ts';
import { EncountersIndexer } from '../storage/encounters.ts';
import { loadSettings } from '../storage/settings.ts';

function readNonEmptyString(value: unknown, maxLen = 128): string | null {
  if (typeof value !== 'string') {
    return null;
  }
  const trimmed = value.trim();
  if (!trimmed || trimmed.length > maxLen) {
    return null;
  }
  return trimmed;
}

function readOptionalBoolean(value: unknown): boolean | undefined | null {
  if (value === undefined) {
    return undefined;
  }
  return typeof value === 'boolean' ? value : null;
}

function readOptionalBoundedInt(
  value: unknown,
  min: number,
  max: number,
  fallback: number,
): number | null {
  if (value === undefined) {
    return fallback;
  }
  if (typeof value !== 'number' || !Number.isInteger(value) || value < min || value > max) {
    return null;
  }
  return value;
}

function readPlayerIds(value: unknown): string[] | null {
  if (!Array.isArray(value) || value.length > 20) {
    return null;
  }
  const ids: string[] = [];
  for (const item of value) {
    const cleaned = readNonEmptyString(item, 128);
    if (!cleaned) {
      return null;
    }
    ids.push(cleaned);
  }
  return ids;
}

function validateMessage(raw: unknown): WidepeekMessage | null {
  if (!raw || typeof raw !== 'object' || !('type' in raw)) {
    return null;
  }
  const msg = raw as Record<string, unknown>;
  switch (msg.type) {
    case 'GET_CURRENT_USER':
      return { type: 'GET_CURRENT_USER' };
    case 'GET_USER_BY_NICKNAME': {
      const nickname = readNonEmptyString(msg.nickname, 64);
      return nickname ? { type: 'GET_USER_BY_NICKNAME', nickname } : null;
    }
    case 'GET_USER_BY_ID': {
      const playerId = readNonEmptyString(msg.playerId, 128);
      return playerId ? { type: 'GET_USER_BY_ID', playerId } : null;
    }
    case 'GET_MATCH_DETAILS': {
      const matchId = readNonEmptyString(msg.matchId, 128);
      const bypassCache = readOptionalBoolean(msg.bypassCache);
      if (!matchId || bypassCache === null) {
        return null;
      }
      return { type: 'GET_MATCH_DETAILS', matchId, bypassCache };
    }
    case 'GET_MATCH_DEMO_URL': {
      const matchId = readNonEmptyString(msg.matchId, 128);
      return matchId ? { type: 'GET_MATCH_DEMO_URL', matchId } : null;
    }
    case 'GET_PLAYER_HISTORY': {
      const playerId = readNonEmptyString(msg.playerId, 128);
      const size = readOptionalBoundedInt(msg.size, 1, 100, 30);
      const page = readOptionalBoundedInt(msg.page, 0, 100, 0);
      if (!playerId || size === null || page === null) {
        return null;
      }
      return { type: 'GET_PLAYER_HISTORY', playerId, size, page };
    }
    case 'GET_PLAYER_LIFETIME_MATCHES': {
      const playerId = readNonEmptyString(msg.playerId, 128);
      return playerId ? { type: 'GET_PLAYER_LIFETIME_MATCHES', playerId } : null;
    }
    case 'GET_CHALLENGER_CUTOFF': {
      const region = readNonEmptyString(msg.region, 32);
      return region ? { type: 'GET_CHALLENGER_CUTOFF', region } : null;
    }
    case 'GET_ENCOUNTERS': {
      const playerIds = readPlayerIds(msg.playerIds);
      return playerIds ? { type: 'GET_ENCOUNTERS', playerIds } : null;
    }
    case 'GET_ENCOUNTERS_STATUS':
      return { type: 'GET_ENCOUNTERS_STATUS' };
    case 'TRIGGER_ENCOUNTERS_SYNC': {
      const force = readOptionalBoolean(msg.force);
      if (force === null) {
        return null;
      }
      return { type: 'TRIGGER_ENCOUNTERS_SYNC', force };
    }
    default:
      return null;
  }
}

function readOwnRuntimeId(runtime: unknown): string | null {
  if (!runtime || typeof runtime !== 'object' || !('id' in runtime)) {
    return null;
  }
  const id = (runtime as { id?: unknown }).id;
  return typeof id === 'string' && id.length > 0 ? id : null;
}

function isAllowedSender(sender: unknown, ownRuntimeId: string | null): boolean {
  if (!ownRuntimeId) {
    return true;
  }
  if (!sender || typeof sender !== 'object' || !('id' in sender)) {
    return false;
  }
  const senderId = (sender as { id?: unknown }).id;
  return typeof senderId === 'string' && senderId === ownRuntimeId;
}

export default defineBackground(() => {
  const client = new FaceitClient();
  const db = createWidepeekDb();

  async function getNormalizedHistory(
    playerId: string,
    size = 30,
    page = 0,
  ): Promise<FaceitPlayerMatchStatRow[]> {
    const rawRows = await client.getRawPlayerMatchHistory(playerId, size, page);
    const normalized: FaceitPlayerMatchStatRow[] = [];
    for (const raw of rawRows) {
      const parsed = normalizeMatchStatRow(raw);
      if (parsed && parsed.game === 'cs2') {
        normalized.push(parsed);
      }
    }
    return normalized;
  }

  async function getMatchWithCache(matchId: string, bypassCache = false) {
    if (!bypassCache) {
      const cached = await db.getCachedMatch(matchId);
      if (cached && cached.status === 'FINISHED') {
        return cached;
      }
    }
    const fresh = await client.getMatchDetails(matchId, bypassCache);
    if (fresh && fresh.game === 'cs2' && fresh.status === 'FINISHED') {
      await db.putCachedMatch(fresh);
    }
    return fresh;
  }

  const indexer = new EncountersIndexer(db, {
    getPlayerHistory: getNormalizedHistory,
    getMatchDetails: (matchId) => getMatchWithCache(matchId, false),
  });

  async function handleMessage(message: WidepeekMessage): Promise<WidepeekEnvelope<unknown>> {
    try {
      switch (message.type) {
        case 'GET_CURRENT_USER': {
          const user = await client.getCurrentUser();
          if (user) {
            const settings = await loadSettings();
            void indexer.syncForUser(user.id, settings.encountersMatchLimit, false).catch(() => {});
          }
          return { ok: true, data: user };
        }
        case 'GET_USER_BY_NICKNAME': {
          const user = await client.getUserByNickname(message.nickname);
          return { ok: true, data: user };
        }
        case 'GET_USER_BY_ID': {
          const user = await client.getUserById(message.playerId);
          return { ok: true, data: user };
        }
        case 'GET_MATCH_DETAILS': {
          const match = await getMatchWithCache(message.matchId, Boolean(message.bypassCache));
          return { ok: true, data: match };
        }
        case 'GET_MATCH_DEMO_URL': {
          const match = await getMatchWithCache(message.matchId, false);
          const candidate = match?.demoUrls?.find(isHttpsUrl) ?? null;
          return { ok: true, data: candidate ? candidate.trim() : null };
        }
        case 'GET_PLAYER_HISTORY': {
          const rows = await getNormalizedHistory(
            message.playerId,
            message.size ?? 30,
            message.page ?? 0,
          );
          return { ok: true, data: rows };
        }
        case 'GET_PLAYER_LIFETIME_MATCHES': {
          const count = await client.getPlayerLifetimeMatches(message.playerId);
          return { ok: true, data: count };
        }
        case 'GET_CHALLENGER_CUTOFF': {
          const cutoff = await client.getChallengerCutoff(message.region);
          return { ok: true, data: cutoff };
        }
        case 'GET_ENCOUNTERS': {
          const user = await client.getCurrentUser();
          const settings = await loadSettings();
          if (!user) {
            return { ok: true, data: {} };
          }
          const map = await indexer.lookupLobby(
            user.id,
            message.playerIds,
            settings.encountersMatchLimit,
          );
          return { ok: true, data: map };
        }
        case 'GET_ENCOUNTERS_STATUS': {
          const user = await client.getCurrentUser();
          const settings = await loadSettings();
          const status = await indexer.getStatus(user?.id ?? null, settings.encountersMatchLimit);
          return { ok: true, data: status };
        }
        case 'TRIGGER_ENCOUNTERS_SYNC': {
          const user = await client.getCurrentUser();
          const settings = await loadSettings();
          if (!user) {
            const status = await indexer.getStatus(null, settings.encountersMatchLimit);
            return { ok: true, data: status };
          }
          const status = await indexer.syncForUser(
            user.id,
            settings.encountersMatchLimit,
            Boolean(message.force),
          );
          return { ok: true, data: status };
        }
        default: {
          return { ok: false, error: 'Unsupported message type' };
        }
      }
    } catch (error) {
      const msg = error instanceof Error ? error.message : 'Unexpected background error';
      return { ok: false, error: msg };
    }
  }

  const runtimeApi = getExtensionApi();
  const ownRuntimeId = readOwnRuntimeId(runtimeApi?.runtime);

  runtimeApi?.runtime?.onMessage.addListener(
    (message, sender, sendResponse) => {
      if (!isAllowedSender(sender, ownRuntimeId)) {
        return false;
      }
      if (!message || typeof message !== 'object' || !('type' in message)) {
        return false;
      }
      const validated = validateMessage(message);
      if (!validated) {
        sendResponse({ ok: false, error: 'Invalid message payload' });
        return false;
      }
      void handleMessage(validated).then(sendResponse).catch(() => {});
      return true;
    },
  );
});
