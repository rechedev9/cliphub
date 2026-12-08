import type { FaceitMatchDetails } from '../../faceit/types.ts';
import type { WidepeekSettings } from '../../storage/settings.ts';

const FACEIT_ROOM_ID_RE = /^[0-9]{1,8}-[0-9a-f-]{8,64}$/i;

export function isFinishedCs2Match(match: FaceitMatchDetails | null): boolean {
  if (match === null || match.game !== 'cs2') {
    return false;
  }
  const status = (match.status || match.state || '').toUpperCase();
  return status === 'FINISHED';
}

export function buildStudioMatchUrl(matchId: string): string | null {
  const trimmed = matchId.trim();
  if (!FACEIT_ROOM_ID_RE.test(trimmed)) {
    return null;
  }
  return `socialpro://faceit-match/${trimmed}`;
}

export function shouldShowStudioBridge({
  match,
  settings,
}: {
  match: FaceitMatchDetails | null;
  settings: WidepeekSettings;
}): boolean {
  return settings.enabled && settings.features.studioBridgeEnabled && isFinishedCs2Match(match);
}
