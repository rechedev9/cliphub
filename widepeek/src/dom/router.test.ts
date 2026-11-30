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

test('isRouteAllowedForCs2 blocks non-CS2 game pages and handles multi-subtag locales', () => {
  assert.equal(isRouteAllowedForCs2(parseFaceitRoute('/en/dota2')), false);
  assert.equal(isRouteAllowedForCs2(parseFaceitRoute('/en/lol')), false);
  assert.equal(isRouteAllowedForCs2(parseFaceitRoute('/lol')), false);
  assert.equal(isRouteAllowedForCs2(parseFaceitRoute('/en/valorant/matchmaking')), false);
  assert.equal(isRouteAllowedForCs2(parseFaceitRoute('/en/csgo')), false);
  assert.equal(isRouteAllowedForCs2(parseFaceitRoute('/en/games/dota2')), false);
  assert.equal(isRouteAllowedForCs2(parseFaceitRoute('/en/matchmaking/dota2')), false);

  const zhDotaRoom = parseFaceitRoute('/zh-hans/dota2/room/1-xyz');
  assert.equal(zhDotaRoom.kind, 'matchroom');
  assert.equal(zhDotaRoom.locale, 'zh-hans');
  assert.equal(zhDotaRoom.game, 'dota2');
  assert.equal(isRouteAllowedForCs2(zhDotaRoom), false);

  const zhDotaProfile = parseFaceitRoute('/zh-hans/players/foo/dota2');
  assert.equal(zhDotaProfile.kind, 'profile_stats');
  assert.equal(zhDotaProfile.locale, 'zh-hans');
  assert.equal(zhDotaProfile.game, 'dota2');
  assert.equal(isRouteAllowedForCs2(zhDotaProfile), false);

  const zhCs2Room = parseFaceitRoute('/zh-hans/cs2/room/1-abc');
  assert.equal(zhCs2Room.kind, 'matchroom');
  assert.equal(zhCs2Room.locale, 'zh-hans');
  assert.equal(zhCs2Room.game, 'cs2');
  assert.equal(isRouteAllowedForCs2(zhCs2Room), true);

  assert.equal(isRouteAllowedForCs2(parseFaceitRoute('/')), true);
  assert.equal(isRouteAllowedForCs2(parseFaceitRoute('/en')), true);
  assert.equal(isRouteAllowedForCs2(parseFaceitRoute('/zh-hans')), true);
  assert.equal(isRouteAllowedForCs2(parseFaceitRoute('/en/cs2')), true);
  assert.equal(isRouteAllowedForCs2(parseFaceitRoute('/en/home')), true);
  assert.equal(isRouteAllowedForCs2(parseFaceitRoute('/en/matchmaking')), true);
});

test('parseFaceitRoute survives malformed percent-encoding without throwing URIError', () => {
  const badRoom = parseFaceitRoute('/en/cs2/room/1-abc%ZZ');
  assert.equal(badRoom.kind, 'matchroom');
  assert.equal(badRoom.matchId, '1-abc%ZZ');

  const badProfile = parseFaceitRoute('/en/players/foo%E0%A4%A');
  assert.equal(badProfile.kind, 'profile');
  assert.equal(badProfile.nickname, 'foo%E0%A4%A');
});
