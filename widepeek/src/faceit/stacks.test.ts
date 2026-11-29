import assert from 'node:assert/strict';
import { test } from 'node:test';

import { buildPlayerStackMap, detectMatchStacks } from './stacks.ts';
import type { FaceitMatchPlayer } from './types.ts';

function makePlayer(id: string, partyId?: string): FaceitMatchPlayer {
  return {
    id,
    nickname: id,
    avatar: '',
    country: 'EU',
    gameId: id,
    gameName: id,
    gameSkillLevel: 10,
    elo: 2100,
    partyId,
  };
}

test('detectMatchStacks groups teammates with shared non-empty partyId of size >= 2', () => {
  const faction1 = [
    makePlayer('p1', 'party-a'),
    makePlayer('p2', 'party-a'),
    makePlayer('p3', 'party-solo'),
    makePlayer('p4', '   '),
    makePlayer('p5'),
  ];
  const faction2 = [
    makePlayer('q1', 'party-b'),
    makePlayer('q2', 'party-b'),
    makePlayer('q3', 'party-b'),
    makePlayer('q4', 'party-a'),
    makePlayer('q5', 'party-c'),
  ];

  const groups = detectMatchStacks(faction1, faction2);
  assert.equal(groups.length, 2);

  assert.deepEqual(groups[0], {
    partyId: 'party-a',
    faction: 'faction1',
    playerIds: ['p1', 'p2'],
    colorIndex: 0,
    size: 2,
  });
  assert.deepEqual(groups[1], {
    partyId: 'party-b',
    faction: 'faction2',
    playerIds: ['q1', 'q2', 'q3'],
    colorIndex: 1,
    size: 3,
  });
});

test('detectMatchStacks assigns sequential colorIndex across multiple stacks in same faction', () => {
  const faction1 = [
    makePlayer('a1', 'duo1'),
    makePlayer('a2', 'duo1'),
    makePlayer('a3', 'duo2'),
    makePlayer('a4', 'duo2'),
    makePlayer('a5'),
  ];
  const faction2 = [
    makePlayer('b1', 'five'),
    makePlayer('b2', 'five'),
    makePlayer('b3', 'five'),
    makePlayer('b4', 'five'),
    makePlayer('b5', 'five'),
  ];

  const groups = detectMatchStacks(faction1, faction2);
  assert.deepEqual(
    groups.map((g) => ({ partyId: g.partyId, faction: g.faction, colorIndex: g.colorIndex, size: g.size })),
    [
      { partyId: 'duo1', faction: 'faction1', colorIndex: 0, size: 2 },
      { partyId: 'duo2', faction: 'faction1', colorIndex: 1, size: 2 },
      { partyId: 'five', faction: 'faction2', colorIndex: 2, size: 5 },
    ],
  );
});

test('buildPlayerStackMap indexes all stacked players by playerId', () => {
  const groups = detectMatchStacks(
    [makePlayer('p1', 'duo'), makePlayer('p2', 'duo'), makePlayer('solo')],
    [],
  );
  const byPlayer = buildPlayerStackMap(groups);
  assert.equal(byPlayer.size, 2);
  assert.equal(byPlayer.get('p1')?.partyId, 'duo');
  assert.equal(byPlayer.get('p2')?.colorIndex, 0);
  assert.equal(byPlayer.get('solo'), undefined);
});

test('detectMatchStacks deduplicates repeated player ids within the same faction', () => {
  const groups = detectMatchStacks(
    [makePlayer('dup-1', 'party-x'), makePlayer('dup-1', 'party-x')],
    [],
  );
  assert.equal(groups.length, 0);

  const dedupedTrio = detectMatchStacks(
    [
      makePlayer('p1', 'party-y'),
      makePlayer('p1', 'party-y'),
      makePlayer('p2', 'party-y'),
    ],
    [],
  );
  assert.equal(dedupedTrio.length, 1);
  assert.deepEqual(dedupedTrio[0]?.playerIds, ['p1', 'p2']);
  assert.equal(dedupedTrio[0]?.size, 2);
});
