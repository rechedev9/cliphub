import { defineBackground } from 'wxt/utils/define-background';
import { FaceitClient } from '../faceit/client.ts';
import { normalizeMatchStatRow } from '../faceit/stats.ts';
import type { FaceitPlayerMatchStatRow } from '../faceit/types.ts';
import { getExtensionApi } from '../lib/ext-api.ts';
import type { WidepeekEnvelope, WidepeekMessage } from '../lib/messaging.ts';
import { createWidepeekDb } from '../storage/db.ts';
import { EncountersIndexer } from '../storage/encounters.ts';
import { loadSettings } from '../storage/settings.ts';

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
          return { ok: true, data: match?.demoUrls?.[0] ?? null };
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

  runtimeApi?.runtime?.onMessage.addListener(
    (message, _sender, sendResponse) => {
      if (!message || typeof message !== 'object' || !('type' in message)) {
        return false;
      }
      void handleMessage(message as WidepeekMessage).then(sendResponse);
      return true;
    },
  );
});
