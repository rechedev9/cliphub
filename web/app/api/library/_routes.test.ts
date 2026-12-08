import test from 'node:test';
import assert from 'node:assert/strict';
import { isLiteralDocumentPath, libraryUpstreamQuery, matchLibraryRoute, pickLibraryKeys } from './_routes.ts';

const ID = '11111111-1111-4111-8111-111111111111';

test('only whitelisted library routes with valid parameters match', () => {
  assert.ok(matchLibraryRoute('get', ['matches', ID, 'tactical', 'rounds', '12']));
  assert.ok(matchLibraryRoute('PUT', ['matches', ID, 'teams', 't-start']));
  assert.ok(matchLibraryRoute('GET', ['players', '76561198000000001', 'role']));
  assert.equal(matchLibraryRoute('PUT', ['matches', ID, 'teams', 'spectators']), undefined);
  assert.equal(matchLibraryRoute('GET', ['matches', '../jobs']), undefined);
  assert.equal(matchLibraryRoute('GET', ['matches', ID, 'tactical', 'rounds', '0']), undefined);
  assert.equal(matchLibraryRoute('DELETE', ['teams', ID]), undefined);
  assert.equal(matchLibraryRoute('GET', ['series', 'all']), undefined);
  assert.ok(matchLibraryRoute('GET', ['teams', ID, 'scout']));
  assert.ok(matchLibraryRoute('DELETE', ['reports', ID]));
  assert.ok(matchLibraryRoute('GET', ['reports', ID, 'scout']));
  assert.equal(matchLibraryRoute('GET', ['reports', 'all', 'scout']), undefined);
});

test('the upstream query keeps the route names, repeats and order, and drops the rest', () => {
  const route = matchLibraryRoute('GET', ['demos']);
  assert.ok(route);
  const query = libraryUpstreamQuery(route, new URLSearchParams('state=ready&token=x&state=failed&tag=&limit=200'));
  assert.equal(query, 'state=ready&state=failed&limit=200');
});

test('only the listed response keys reach the browser', () => {
  assert.deepEqual(pickLibraryKeys({ id: 'a', secret: 'b', tags: [] }, ['id', 'tags', 'missing']), { id: 'a', tags: [] });
  assert.deepEqual(pickLibraryKeys(['id'], ['id']), {});
  assert.deepEqual(pickLibraryKeys(null, ['id']), {});
});

test('a report patch cannot move the report to another team', () => {
  const route = matchLibraryRoute('PATCH', ['reports', ID]);
  assert.ok(route?.body?.kind === 'json');
  assert.equal(route.body.fields.includes('team_id'), false);
  const scout = matchLibraryRoute('GET', ['teams', ID, 'scout']);
  assert.ok(scout);
  assert.equal(
    libraryUpstreamQuery(scout, new URLSearchParams(`map=de_nuke&match_id=${ID}&side=&token=x&match_id=${ID}`)),
    `map=de_nuke&match_id=${ID}&match_id=${ID}`,
  );
});

test('the replay views and notes are reachable, and a note cannot change match or round', () => {
  assert.ok(matchLibraryRoute('GET', ['matches', ID, 'tactical', 'heatmap']));
  assert.ok(matchLibraryRoute('GET', ['teams', ID, 'overlay']));
  assert.ok(matchLibraryRoute('DELETE', ['annotations', ID]));
  assert.equal(matchLibraryRoute('GET', ['annotations', ID]), undefined);
  const patch = matchLibraryRoute('PATCH', ['annotations', ID]);
  assert.ok(patch?.body?.kind === 'json');
  assert.equal(patch.body.fields.includes('match_id'), false);
  assert.equal(patch.body.fields.includes('round'), false);
  const heat = matchLibraryRoute('GET', ['teams', ID, 'heatmap']);
  assert.ok(heat);
  assert.equal(
    libraryUpstreamQuery(heat, new URLSearchParams('map=de_nuke&kind=timing&slot=3&grenade=smoke&t_to=20&token=x')),
    'map=de_nuke&kind=timing&t_to=20&grenade=smoke',
  );
  const matchHeat = matchLibraryRoute('GET', ['matches', ID, 'tactical', 'heatmap']);
  assert.ok(matchHeat);
  assert.equal(libraryUpstreamQuery(matchHeat, new URLSearchParams('team=ct-start&slot=3&kind=death')), 'team=ct-start&slot=3&kind=death');
  assert.equal(
    libraryUpstreamQuery(matchHeat, new URLSearchParams('team=t-start&subject=2&subject=4&t_from_plant=1')),
    'team=t-start&subject=2&subject=4&t_from_plant=1',
  );
  const matchOverlay = matchLibraryRoute('GET', ['matches', ID, 'tactical', 'overlay']);
  assert.ok(matchOverlay);
  assert.equal(libraryUpstreamQuery(matchOverlay, new URLSearchParams('buy=full&subject=2&limit=40')), 'buy=full&subject=2&limit=40');
  assert.equal(libraryUpstreamQuery(heat, new URLSearchParams('map=de_nuke&subject=2')), 'map=de_nuke');
});

test('the stratbook routes are reachable and a play patch cannot move its map, side or origin', () => {
  assert.ok(matchLibraryRoute('GET', ['plays']));
  assert.ok(matchLibraryRoute('GET', ['plays', 'export']));
  assert.ok(matchLibraryRoute('DELETE', ['plays', ID]));
  assert.ok(matchLibraryRoute('GET', ['teams', ID, 'plays']));
  assert.ok(matchLibraryRoute('GET', ['teams', ID, 'grenades']));
  assert.ok(matchLibraryRoute('GET', ['matches', ID, 'tactical', 'rounds', '3', 'play']));
  assert.ok(matchLibraryRoute('GET', ['matches', ID, 'tactical', 'rounds', '3', 'lineups']));
  assert.equal(matchLibraryRoute('DELETE', ['plays', 'export']), undefined);
  assert.equal(matchLibraryRoute('GET', ['matches', ID, 'tactical', 'rounds', '0', 'play']), undefined);
  const patch = matchLibraryRoute('PATCH', ['plays', ID]);
  assert.ok(patch?.body?.kind === 'json');
  for (const field of ['map', 'side', 'origin', 'positions_seconds']) assert.equal(patch.body.fields.includes(field), false);
  assert.ok(patch.body.fields.includes('roles'));
  const imported = matchLibraryRoute('POST', ['plays', 'import']);
  assert.ok(imported?.body?.kind === 'json');
  assert.equal(imported.body.maxBytes, 8 * 1024 * 1024);
  const draft = matchLibraryRoute('GET', ['matches', ID, 'tactical', 'rounds', '3', 'play']);
  assert.ok(draft);
  assert.equal(libraryUpstreamQuery(draft, new URLSearchParams('team_key=t-start&tick=900&slot=1')), 'team_key=t-start&tick=900');
});

test('the playbook keeps its side and the prep drops it', () => {
  const playbook = matchLibraryRoute('GET', ['teams', ID, 'playbook']);
  const prep = matchLibraryRoute('GET', ['teams', ID, 'prep']);
  assert.ok(playbook && prep);
  assert.equal(matchLibraryRoute('POST', ['teams', ID, 'playbook']), undefined);
  assert.equal(libraryUpstreamQuery(playbook, new URLSearchParams('map=de_nuke&side=T&slot=2')), 'map=de_nuke&side=T');
  assert.equal(libraryUpstreamQuery(prep, new URLSearchParams(`map=de_nuke&side=T&opponent_id=${ID}`)), `map=de_nuke&opponent_id=${ID}`);
});

test('the metrics routes are read only and a player metrics query keeps its own names', () => {
  assert.ok(matchLibraryRoute('GET', ['matches', ID, 'metrics']));
  assert.ok(matchLibraryRoute('GET', ['reports', ID, 'metrics']));
  assert.equal(matchLibraryRoute('POST', ['matches', ID, 'metrics']), undefined);
  assert.equal(matchLibraryRoute('GET', ['players', 'nick', 'metrics']), undefined);
  const player = matchLibraryRoute('GET', ['players', '76561198000000001', 'metrics']);
  assert.ok(player);
  assert.equal(
    libraryUpstreamQuery(player, new URLSearchParams('map=de_nuke&side=T&limit=20&steamid=1&token=x')),
    'map=de_nuke&side=T&limit=20',
  );
});

test('series, map history and the veto simulator are reachable with their own names only', () => {
  for (const method of ['GET', 'PATCH', 'DELETE']) assert.ok(matchLibraryRoute(method, ['series', ID]));
  assert.ok(matchLibraryRoute('POST', ['series']));
  assert.equal(matchLibraryRoute('PUT', ['series', ID]), undefined);
  const series = matchLibraryRoute('PATCH', ['series', ID]);
  assert.ok(series?.body?.kind === 'json');
  assert.deepEqual(series.body.fields, ['format', 'event', 'veto', 'team_ids', 'vetoes']);
  assert.ok(matchLibraryRoute('GET', ['teams', ID, 'maps']));
  const mapCounts = matchLibraryRoute('GET', ['teams', ID, 'map-counts']);
  assert.ok(mapCounts);
  assert.equal(
    libraryUpstreamQuery(mapCounts, new URLSearchParams(`map=de_nuke&opponent_id=${ID}&max_matches=5&whose=own&token=x`)),
    `map=de_nuke&opponent_id=${ID}&max_matches=5&whose=own`,
  );
  const tagged = matchLibraryRoute('GET', ['teams', ID, 'side-stats']);
  assert.ok(tagged);
  assert.equal(
    libraryUpstreamQuery(tagged, new URLSearchParams(`match_tag=scrim&match_tag=LAN&exclude_match_tag=oficial&event=IEM&exclude_tactic=${ID}`)),
    `exclude_tactic=${ID}&match_tag=scrim&match_tag=LAN&exclude_match_tag=oficial&event=IEM`,
  );
  const veto = matchLibraryRoute('GET', ['teams', ID, 'veto']);
  assert.ok(veto);
  assert.equal(
    libraryUpstreamQuery(veto, new URLSearchParams(`opponent_id=${ID}&format=bo3&first=a&pool=de_nuke&pool=de_mirage&done=de_nuke&token=x`)),
    `opponent_id=${ID}&format=bo3&first=a&pool=de_nuke&pool=de_mirage&done=de_nuke`,
  );
  const bombsites = matchLibraryRoute('GET', ['teams', ID, 'bombsites']);
  assert.ok(bombsites);
  assert.equal(libraryUpstreamQuery(bombsites, new URLSearchParams('map=de_nuke&side=CT&limit=5')), 'map=de_nuke&side=CT');
  const sideStats = matchLibraryRoute('GET', ['teams', ID, 'side-stats']);
  assert.ok(sideStats);
  assert.equal(
    libraryUpstreamQuery(sideStats, new URLSearchParams(`side=T&buy=semi&buy=force&opponent_buy=eco&awp=with&compare_team=${ID}&ref=pro`)),
    `side=T&compare_team=${ID}&buy=semi&buy=force&opponent_buy=eco&awp=with`,
  );
  const positions = matchLibraryRoute('GET', ['players', '76561198000000001', 'positions']);
  assert.ok(positions);
  assert.equal(libraryUpstreamQuery(positions, new URLSearchParams('map=de_nuke&side=T&to=x')), 'map=de_nuke&to=x');
  assert.equal(matchLibraryRoute('GET', ['players', 'nick', 'positions']), undefined);
  const job = matchLibraryRoute('POST', ['demos', ID, 'jobs']);
  assert.ok(job?.body?.kind === 'json');
  assert.deepEqual(job.body.fields, ['target_steamid']);
});

test('the baseline and the leaderboard are read only and keep their own query names', () => {
  assert.equal(matchLibraryRoute('POST', ['baseline']), undefined);
  const baseline = matchLibraryRoute('GET', ['baseline']);
  assert.ok(baseline);
  assert.equal(
    libraryUpstreamQuery(baseline, new URLSearchParams('scope=pro&map=de_nuke&metric=kpr&min_rounds=50&token=x')),
    'scope=pro&map=de_nuke&min_rounds=50',
  );
  const board = matchLibraryRoute('GET', ['leaderboard']);
  assert.ok(board);
  assert.equal(
    libraryUpstreamQuery(board, new URLSearchParams('metric=adr&map=de_nuke&min_rounds=80&limit=10&steamid=1')),
    'map=de_nuke&min_rounds=80&metric=adr&limit=10',
  );
  assert.equal(
    libraryUpstreamQuery(board, new URLSearchParams('metric=rating&map=de_anubis&role=b_lurk&side=T&from=2026-08-01T00:00:00Z&source=hltv&x=1')),
    'map=de_anubis&metric=rating&side=T&role=b_lurk&from=2026-08-01T00%3A00%3A00Z&source=hltv',
  );
  assert.equal(
    libraryUpstreamQuery(board, new URLSearchParams('scope=pro&map=de_anubis&days=90&top=30&team_top=15&event=IEM&map_role=Canal&x=1')),
    'scope=pro&map=de_anubis&days=90&top=30&team_top=15&event=IEM&map_role=Canal',
  );
});

test('the norms are read only and forward only the map and the dates', () => {
  assert.equal(matchLibraryRoute('POST', ['norms']), undefined);
  const norms = matchLibraryRoute('GET', ['norms']);
  assert.ok(norms);
  assert.equal(
    libraryUpstreamQuery(norms, new URLSearchParams('map=de_mirage&side=CT&from=2026-01-01T00:00:00Z&team_id=x')),
    'map=de_mirage&from=2026-01-01T00%3A00%3A00Z',
  );
  assert.ok(norms.response.kind === 'json');
  assert.ok(norms.response.keys.includes('playbook'));
});

test('share packages export as downloads with only a message, and import as multipart', () => {
  for (const base of ['reports']) {
    const route = matchLibraryRoute('POST', [base, ID, 'export']);
    assert.equal(route?.response.kind, 'download');
    assert.ok(route?.body?.kind === 'json');
    assert.deepEqual(route.body.fields, ['notes']);
    assert.equal(matchLibraryRoute('GET', [base, ID, 'export']), undefined);
  }
  const imported = matchLibraryRoute('POST', ['import-package']);
  assert.equal(imported?.body?.kind, 'multipart');
  assert.ok(imported?.response.kind === 'json');
  assert.ok(imported.response.keys.includes('report_id'));
});

test('the lineup routes are reachable and a lineup patch cannot move its map, side or grenade', () => {
  for (const method of ['GET', 'PATCH', 'DELETE']) assert.ok(matchLibraryRoute(method, ['lineups', ID]));
  assert.ok(matchLibraryRoute('GET', ['lineups']));
  assert.equal(matchLibraryRoute('DELETE', ['lineups']), undefined);
  assert.equal(matchLibraryRoute('GET', ['lineups', 'all']), undefined);
  const list = matchLibraryRoute('GET', ['lineups']);
  assert.ok(list);
  assert.equal(
    libraryUpstreamQuery(list, new URLSearchParams('map=de_mirage&side=T&grenade=smoke&include_archived=true&limit=1000&team_id=x')),
    'map=de_mirage&side=T&grenade=smoke&include_archived=true&limit=1000',
  );
  const created = matchLibraryRoute('POST', ['lineups']);
  assert.ok(created?.body?.kind === 'json');
  for (const field of ['from', 'map', 'side', 'grenade', 'origin', 'pitch', 'yaw', 'movement']) assert.ok(created.body.fields.includes(field));
  assert.equal(created.body.fields.includes('technique_estimated'), false);
  const patch = matchLibraryRoute('PATCH', ['lineups', ID]);
  assert.ok(patch?.body?.kind === 'json');
  for (const field of ['from', 'map', 'side', 'grenade', 'source']) assert.equal(patch.body.fields.includes(field), false);
  assert.ok(patch.response.kind === 'json');
  assert.ok(patch.response.keys.includes('technique_estimated'));
});

test('the team role sheet is read without a side and written whole, map and both sides only', () => {
  assert.equal(matchLibraryRoute('DELETE', ['teams', ID, 'roles']), undefined);
  assert.equal(matchLibraryRoute('GET', ['teams', 'all', 'roles']), undefined);
  const read = matchLibraryRoute('GET', ['teams', ID, 'roles']);
  assert.ok(read?.response.kind === 'json');
  assert.ok(read.response.keys.includes('suggested'));
  assert.equal(
    libraryUpstreamQuery(read, new URLSearchParams(`map=de_mirage&side=T&opponent_id=${ID}&team_id=x`)),
    `map=de_mirage&opponent_id=${ID}`,
  );
  const write = matchLibraryRoute('PUT', ['teams', ID, 'roles']);
  assert.ok(write?.body?.kind === 'json');
  assert.deepEqual(write.body.fields, ['map', 't', 'ct']);
});

test('the call routes are reachable and a list keeps only its own query names', () => {
  for (const method of ['GET', 'PATCH', 'DELETE']) assert.ok(matchLibraryRoute(method, ['calls', ID]));
  assert.ok(matchLibraryRoute('POST', ['calls']));
  assert.equal(matchLibraryRoute('DELETE', ['calls']), undefined);
  assert.equal(matchLibraryRoute('GET', ['calls', 'all']), undefined);
  const list = matchLibraryRoute('GET', ['calls']);
  assert.ok(list);
  assert.equal(
    libraryUpstreamQuery(list, new URLSearchParams('side=T&status=draft&tag=eco&include_archived=true&limit=1000&map=de_nuke')),
    'side=T&status=draft&tag=eco&include_archived=true&limit=1000',
  );
  const patch = matchLibraryRoute('PATCH', ['calls', ID]);
  assert.ok(patch?.body?.kind === 'json');
  assert.deepEqual(patch.body.fields, ['name', 'side', 'meaning', 'status', 'tags']);
});

test('a callout name is written per map and CS2 place, and the map read can carry its geometry', () => {
  const read = matchLibraryRoute('GET', ['maps', 'de_mirage', 'callouts']);
  assert.ok(read?.response.kind === 'json');
  assert.ok(read.response.keys.includes('geometry'));
  assert.equal(libraryUpstreamQuery(read, new URLSearchParams('geometry=true&team_id=x')), 'geometry=true');
  assert.ok(matchLibraryRoute('DELETE', ['maps', 'de_mirage', 'callouts', 'BombsiteA']));
  assert.equal(matchLibraryRoute('GET', ['maps', 'de_mirage', 'callouts', 'TopofMid']), undefined);
  assert.equal(matchLibraryRoute('PUT', ['maps', 'De Mirage', 'callouts', 'TopofMid']), undefined);
  assert.equal(matchLibraryRoute('PUT', ['maps', 'de_mirage', 'callouts', '..']), undefined);
  const put = matchLibraryRoute('PUT', ['maps', 'de_mirage', 'callouts', 'TopofMid']);
  assert.ok(put?.body?.kind === 'json');
  assert.deepEqual(put.body.fields, ['name']);
});

test('the whole Libreta file goes out and comes back in with every section', () => {
  assert.equal(matchLibraryRoute('POST', ['libreta', 'export']), undefined);
  const exported = matchLibraryRoute('GET', ['libreta', 'export']);
  assert.ok(exported?.response.kind === 'json');
  const imported = matchLibraryRoute('POST', ['plays', 'import']);
  assert.ok(imported?.body?.kind === 'json' && imported.response.kind === 'json');
  for (const section of ['lineups', 'team_roles', 'calls', 'callout_names']) {
    assert.ok(exported.response.keys.includes(section));
    assert.ok(imported.body.fields.includes(section));
  }
  assert.ok(imported.response.keys.includes('sections'));
});

test('the pinned players are read and replaced whole, players only', () => {
  assert.equal(matchLibraryRoute('DELETE', ['pinned-players']), undefined);
  assert.ok(matchLibraryRoute('GET', ['pinned-players']));
  const write = matchLibraryRoute('PUT', ['pinned-players']);
  assert.ok(write?.body?.kind === 'json');
  assert.deepEqual(write.body.fields, ['players']);
});

test('the library search keeps only its query and words', () => {
  const route = matchLibraryRoute('GET', ['search']);
  assert.ok(route);
  assert.equal(libraryUpstreamQuery(route, new URLSearchParams('q=humo+ventana&limit=5&team_id=x')), 'q=humo+ventana&limit=5');
  assert.equal(matchLibraryRoute('POST', ['search']), undefined);
});

test('a pro lineup clip streams only under a recorded clip name', () => {
  const file = 'iberian-soul-vs-og-m1-anubis-r7-t46593-76561198079183361.mp4';
  assert.equal(matchLibraryRoute('GET', ['pro-lineups', 'clips', '2398992', file])?.response.kind, 'stream');
  assert.equal(matchLibraryRoute('GET', ['pro-lineups', 'clips', '2398992', '..%2Fsecret.mp4']), undefined);
  assert.equal(matchLibraryRoute('GET', ['pro-lineups', 'clips', 'x', file]), undefined);
  assert.equal(matchLibraryRoute('GET', ['pro-lineups', 'clips', '2398992', 'a.txt']), undefined);
  const combo = file.replace('.mp4', '-combo.mp4');
  assert.equal(matchLibraryRoute('GET', ['pro-lineups', 'clips', '2398992', combo])?.response.kind, 'stream');
  assert.equal(matchLibraryRoute('GET', ['pro-lineups', 'clips', '2398992', file.replace('.mp4', '-combo-x.mp4')]), undefined);
});

test('pro match routes take only HLTV ids and map entries', () => {
  const list = matchLibraryRoute('GET', ['pro-matches']);
  assert.ok(list);
  assert.equal(libraryUpstreamQuery(list, new URLSearchParams('days=30&team=9565&map=de_nuke&secret=1')), 'days=30&team=9565&map=de_nuke');
  assert.equal(matchLibraryRoute('POST', ['pro-matches', '2400001', 'vitality-vs-faze-m1-mirage', 'import'])?.response.kind, 'json');
  assert.equal(matchLibraryRoute('POST', ['pro-matches', '0', 'a-m1-mirage', 'import']), undefined);
  assert.equal(matchLibraryRoute('POST', ['pro-matches', '2400001', '..%2Fdb', 'import']), undefined);
  assert.equal(matchLibraryRoute('DELETE', ['pro-follows', '9565'])?.response.kind, 'empty');
  assert.equal(matchLibraryRoute('DELETE', ['pro-follows', 'faze']), undefined);
  assert.equal(matchLibraryRoute('POST', ['pro-teams', '9565', 'import'])?.response.kind, 'json');
  assert.equal(matchLibraryRoute('POST', ['pro-teams', 'vitality', 'import']), undefined);
});

test('team voice imports 2 GiB plus the multipart framing, streams a numbered track, and a sync carries only the offset', () => {
  const imported = matchLibraryRoute('POST', ['matches', ID, 'voice']);
  assert.equal(imported?.body?.kind, 'multipart');
  assert.equal(imported?.body?.maxBytes, 2 * 1024 * 1024 * 1024 + 1024 * 1024);
  assert.equal(matchLibraryRoute('GET', ['matches', ID, 'voice', 'tracks', '16', 'audio'])?.response.kind, 'stream');
  assert.equal(matchLibraryRoute('GET', ['matches', ID, 'voice', 'tracks', '17', 'audio']), undefined);
  assert.equal(matchLibraryRoute('GET', ['matches', ID, 'voice', 'tracks', '0', 'audio']), undefined);
  const sync = matchLibraryRoute('PATCH', ['matches', ID, 'voice']);
  assert.deepEqual(sync?.body?.kind === 'json' ? sync.body.fields : [], ['offset_ms', 'auto']);
  assert.ok(matchLibraryRoute('GET', ['voice', 'summary']));
  assert.equal(matchLibraryRoute('POST', ['voice', 'summary']), undefined);
  const search = matchLibraryRoute('GET', ['voice', 'search']);
  assert.ok(search);
  assert.equal(libraryUpstreamQuery(search, new URLSearchParams('q=rota+b&team_id=x&phase=dead&steamid=1')), 'q=rota+b&team_id=x&phase=dead');
  assert.ok(matchLibraryRoute('POST', ['voice', 'transcriber', 'install']));
  assert.equal(matchLibraryRoute('DELETE', ['voice', 'transcriber']), undefined);
  assert.ok(matchLibraryRoute('POST', ['matches', ID, 'voice', 'demo']));
  assert.equal(matchLibraryRoute('GET', ['matches', ID, 'voice', 'demo', '76561198000000001', 'audio'])?.response.kind, 'stream');
  assert.equal(matchLibraryRoute('GET', ['matches', ID, 'voice', 'demo', '..', 'audio']), undefined);
});

test('team documents upload as one bounded form, read as sandboxed HTML and never move to another team', () => {
  const upload = matchLibraryRoute('POST', ['document-uploads']);
  assert.ok(upload?.body?.kind === 'multipart');
  assert.equal(upload.body.maxBytes, 5 * 1024 * 1024 + 64 * 1024);
  assert.equal(matchLibraryRoute('GET', ['documents', ID, 'content'])?.response.kind, 'document');
  assert.equal(matchLibraryRoute('DELETE', ['documents', ID])?.response.kind, 'empty');
  assert.equal(matchLibraryRoute('PATCH', ['documents', ID]), undefined);
  assert.equal(matchLibraryRoute('POST', ['documents']), undefined);
  assert.equal(matchLibraryRoute('GET', ['documents', 'all', 'content']), undefined);
  const list = matchLibraryRoute('GET', ['documents']);
  assert.ok(list);
  assert.equal(libraryUpstreamQuery(list, new URLSearchParams(`team_id=${ID}&q=x&limit=200`)), `team_id=${ID}&limit=200`);
});

test('a document is served only on the literal path the sandbox header rule matches', () => {
  const path = ['documents', ID, 'content'];
  assert.equal(isLiteralDocumentPath(`/api/library/documents/${ID}/content`, path), true);
  assert.equal(isLiteralDocumentPath(`/api/library/documents/${ID}/%63ontent`, path), false);
  assert.equal(isLiteralDocumentPath(`/api/library/%64ocuments/${ID}/content`, path), false);
});

test('library match player card routes expose analysis JSON and desktop PNG stream', () => {
  const card = matchLibraryRoute('GET', ['matches', ID, 'player-card']);
  assert.ok(card && card.response.kind === 'json');
  assert.equal(
    libraryUpstreamQuery(card, new URLSearchParams('steamid=76561198000000001&template=resumen&size=social-4x5&language=en&token=x')),
    'steamid=76561198000000001&template=resumen&size=social-4x5&language=en',
  );
  const png = matchLibraryRoute('GET', ['matches', ID, 'player-card', 'png']);
  assert.ok(png && png.response.kind === 'stream');
});
