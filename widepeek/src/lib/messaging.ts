import type {
  EncounterSummary,
  EncountersIndexStatus,
  FaceitMatchDetails,
  FaceitPlayerMatchStatRow,
  FaceitUserProfile,
} from '../faceit/types.ts';
import { getExtensionApi } from './ext-api.ts';

export type WidepeekMessage =
  | { type: 'GET_CURRENT_USER' }
  | { type: 'GET_USER_BY_NICKNAME'; nickname: string }
  | { type: 'GET_USER_BY_ID'; playerId: string }
  | { type: 'GET_MATCH_DETAILS'; matchId: string; bypassCache?: boolean }
  | { type: 'GET_MATCH_DEMO_URL'; matchId: string }
  | { type: 'GET_PLAYER_HISTORY'; playerId: string; size?: number; page?: number }
  | { type: 'GET_PLAYER_LIFETIME_MATCHES'; playerId: string }
  | { type: 'GET_CHALLENGER_CUTOFF'; region: string }
  | { type: 'GET_ENCOUNTERS'; playerIds: string[] }
  | { type: 'GET_ENCOUNTERS_STATUS' }
  | { type: 'TRIGGER_ENCOUNTERS_SYNC'; force?: boolean };

export type WidepeekResponseMap = {
  GET_CURRENT_USER: FaceitUserProfile | null;
  GET_USER_BY_NICKNAME: FaceitUserProfile | null;
  GET_USER_BY_ID: FaceitUserProfile | null;
  GET_MATCH_DETAILS: FaceitMatchDetails | null;
  GET_MATCH_DEMO_URL: string | null;
  GET_PLAYER_HISTORY: FaceitPlayerMatchStatRow[];
  GET_PLAYER_LIFETIME_MATCHES: number | null;
  GET_CHALLENGER_CUTOFF: number | null;
  GET_ENCOUNTERS: Record<string, EncounterSummary>;
  GET_ENCOUNTERS_STATUS: EncountersIndexStatus;
  TRIGGER_ENCOUNTERS_SYNC: EncountersIndexStatus;
};

export interface WidepeekEnvelope<T> {
  ok: boolean;
  data?: T;
  error?: string;
}

export async function sendRuntimeMessage<K extends WidepeekMessage['type']>(
  message: Extract<WidepeekMessage, { type: K }>,
): Promise<WidepeekResponseMap[K]> {
  const api = getExtensionApi();
  if (!api?.runtime?.sendMessage) {
    throw new Error('Extension runtime unavailable');
  }
  const response = (await api.runtime.sendMessage(message)) as WidepeekEnvelope<
    WidepeekResponseMap[K]
  >;
  if (!response || !response.ok) {
    throw new Error(response?.error ?? `Message ${message.type} failed`);
  }
  return response.data as WidepeekResponseMap[K];
}
