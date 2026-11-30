import type { FaceitMatchPlayer, StackGroup } from './types';

function collectFactionStacks(
  players: FaceitMatchPlayer[],
  faction: 'faction1' | 'faction2',
  startColorIndex: number,
): StackGroup[] {
  const byParty = new Map<string, Set<string>>();
  for (const player of players) {
    const partyId = typeof player.partyId === 'string' ? player.partyId.trim() : '';
    if (!partyId || !player.id) {
      continue;
    }
    const existing = byParty.get(partyId);
    if (existing) {
      existing.add(player.id);
    } else {
      byParty.set(partyId, new Set([player.id]));
    }
  }

  const groups: StackGroup[] = [];
  let nextColorIndex = startColorIndex;
  for (const [partyId, playerIdSet] of byParty.entries()) {
    if (playerIdSet.size < 2) {
      continue;
    }
    const playerIds = Array.from(playerIdSet);
    groups.push({
      partyId,
      faction,
      playerIds,
      colorIndex: nextColorIndex,
      size: playerIds.length,
    });
    nextColorIndex += 1;
  }
  return groups;
}

export function detectMatchStacks(
  faction1: FaceitMatchPlayer[],
  faction2: FaceitMatchPlayer[],
): StackGroup[] {
  const f1Groups = collectFactionStacks(faction1, 'faction1', 0);
  const f2Groups = collectFactionStacks(faction2, 'faction2', f1Groups.length);
  return [...f1Groups, ...f2Groups];
}

export function buildPlayerStackMap(groups: StackGroup[]): Map<string, StackGroup> {
  const map = new Map<string, StackGroup>();
  for (const group of groups) {
    for (const playerId of group.playerIds) {
      map.set(playerId, group);
    }
  }
  return map;
}
