import assert from 'node:assert/strict';
import { test } from 'node:test';

import { isRouteAllowedForCs2, parseFaceitRoute } from './router.ts';

test('parseFaceitRoute detects CS2 matchroom with locale', () => {
  const route = parseFaceitRoute('/en/cs2/room/1-abc-def-123/scoreboard');
  assert.equal(route.kind, 'matchroom');
  assert.equal(route.game, 'cs2');
  assert.equal(route.matchId, '1-abc-def-123');
  assert.equal(isRouteAllowedForCs2(route), true);
});

test('isRouteAllowedForCs2 blocks non-CS2 matchrooms and stats', () => {
  const dotaRoom = parseFaceitRoute('/en/dota2/room/1-xyz');
  assert.equal(dotaRoom.kind, 'matchroom');
  assert.equal(dotaRoom.game, 'dota2');
  assert.equal(isRouteAllowedForCs2(dotaRoom), false);

  const lolStats = parseFaceitRoute('/es/players/someplayer/stats/lol_EUW');
  assert.equal(lolStats.kind, 'profile_stats');
  assert.equal(isRouteAllowedForCs2(lolStats), false);
});

test('parseFaceitRoute detects CS2 profile stats and matches', () => {
  const stats = parseFaceitRoute('/en/players/s1mple/stats/cs2');
  assert.equal(stats.kind, 'profile_stats');
  assert.equal(stats.nickname, 's1mple');
  assert.equal(isRouteAllowedForCs2(stats), true);

  const matches = parseFaceitRoute('/en/players/donk/matches');
  assert.equal(matches.kind, 'profile_matches');
  assert.equal(matches.nickname, 'donk');
  assert.equal(isRouteAllowedForCs2(matches), true);

  const directCs2Profile = parseFaceitRoute('/es/players/donk/cs2');
  assert.equal(directCs2Profile.kind, 'profile_stats');
  assert.equal(directCs2Profile.game, 'cs2');
  assert.equal(isRouteAllowedForCs2(directCs2Profile), true);

  const directDotaProfile = parseFaceitRoute('/es/players/foo/dota2');
  assert.equal(directDotaProfile.kind, 'profile_stats');
  assert.equal(directDotaProfile.game, 'dota2');
  assert.equal(isRouteAllowedForCs2(directDotaProfile), false);
});
