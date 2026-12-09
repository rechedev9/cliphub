import test from 'node:test';
import assert from 'node:assert/strict';
import { NAV_AREA_LABEL, NAV_SECTIONS, RETIRED_ROUTES, isToolPage, retiredHref, retiredRedirect, sectionForPath } from './nav.ts';

const RAIL = [
  ['create', 'Inicio', '/inicio'],
  ['create', 'Demo completa', '/videos-largos'],
  ['create', 'Short', '/shorts'],
  ['create', 'Clips de stream', '/streams'],
  ['create', 'Mis vídeos', '/mis-videos'],
  ['analyze', 'Partidas', '/partidas'],
  ['analyze', 'Replay 2D', '/replay'],
  ['analyze', 'Buscador de patrones', '/patrones'],
  ['analyze', 'Equipos', '/equipos'],
  ['analyze', 'Jugadores', '/jugadores'],
  ['analyze', 'Jugadores FACEIT', '/jugadores/faceit'],
  ['analyze', 'Ranking', '/ranking'],
  ['analyze', 'Libreta', '/libreta'],
  ['analyze', 'Editor de tácticas', '/tacticas/nueva'],
  ['analyze', 'Lineups pro', '/lineups'],
  ['analyze', 'Informes', '/informes'],
  ['chrome', 'Almacenamiento', '/almacenamiento'],
  ['chrome', 'Ajustes', '/settings'],
] as const;

test('nav: sections follow rail order, split into Crear and Analizar', () => {
  assert.deepEqual(
    NAV_SECTIONS.map((section) => [section.area, section.label, section.href]),
    RAIL,
  );
  assert.deepEqual(NAV_AREA_LABEL, { create: 'Crear', analyze: 'Analizar' });
});

test('nav: hrefs are unique', () => {
  const hrefs = NAV_SECTIONS.map((section) => section.href);
  assert.equal(new Set(hrefs).size, hrefs.length);
});

test('nav: every retired door lands inside a live section', () => {
  const live = new Set<string>(NAV_SECTIONS.map((section) => section.href));
  for (const [from, to] of Object.entries(RETIRED_ROUTES)) {
    assert.equal(live.has(from), false, `${from} is retired and must not be in the rail`);
    assert.notEqual(sectionForPath(to.split('?')[0]), null, `${from} → ${to} must land on a live section`);
  }
  assert.equal(RETIRED_ROUTES['/ideas'], '/inicio');
});

test('nav: a nested route lights its section, a series lights Short, a player sheet sits under Jugadores', () => {
  assert.equal(sectionForPath('/partidas/1b9d6bcd-bbfd-4b2d-9b5d-ab8dfbbd4bed')?.href, '/partidas');
  assert.equal(sectionForPath('/mis-videos/abc/publicar/clip')?.href, '/mis-videos');
  assert.equal(sectionForPath('/series/abc')?.href, '/shorts');
  assert.equal(sectionForPath('/jugadores')?.href, '/jugadores');
  assert.equal(sectionForPath('/jugadores/76561198000000000')?.href, '/jugadores');
  assert.equal(sectionForPath('/jugadores/faceit')?.href, '/jugadores/faceit');
  assert.equal(sectionForPath('/jugadores/faceit/abc')?.href, '/jugadores/faceit');
  assert.equal(sectionForPath('/patrones/abc')?.href, '/patrones');
  assert.equal(sectionForPath('/videos-largos/serie/abc')?.href, '/videos-largos');
  assert.equal(sectionForPath('/shortsx'), null);
  assert.equal(sectionForPath('/'), null);
});

test('nav: a renamed section keeps the nested path and the query of the old URL', () => {
  assert.equal(retiredHref('/resultados'), '/mis-videos');
  assert.equal(
    retiredHref('/resultados', { rest: ['job 1', 'publicar', 'clip'], search: { origen: 'short', tag: ['a', 'b'], none: undefined } }),
    '/mis-videos/job%201/publicar/clip?origen=short&tag=a&tag=b',
  );
  assert.equal(retiredHref('/tactical', { rest: ['abc'], search: { round: '4' } }), '/partidas/abc?round=4');
  assert.equal(retiredHref('/resultados', { rest: ['job%201', '100%'] }), '/mis-videos/job%201/100%25');
});

test('nav: the proxy sends every retired door to its new section', () => {
  const none = new URLSearchParams();
  for (const [from, to] of Object.entries(RETIRED_ROUTES)) assert.equal(retiredRedirect(from, none), to, from);
  assert.equal(retiredRedirect('/clips', new URLSearchParams('a=1')), '/mis-videos');
  assert.equal(
    retiredRedirect('/resultados/job%201/publicar', new URLSearchParams('tag=a&tag=b')),
    '/mis-videos/job%201/publicar?tag=a&tag=b',
  );
  assert.equal(retiredRedirect('/tactical', new URLSearchParams('round=4')), '/partidas?round=4');
  assert.equal(retiredRedirect('/stratbook/play.v2', none), '/libreta/play.v2');
  assert.equal(retiredRedirect('/matches/abc', none), null);
  assert.equal(retiredRedirect('/full-demo/abc', none), null);
  assert.equal(retiredRedirect('/clips/abc', none), null);
  assert.equal(retiredRedirect('/mis-videos', none), null);
  assert.equal(retiredRedirect('/constructor', none), null);
  assert.equal(retiredRedirect('/', none), null);
});

test('nav: the tool pages drop the breadcrumb and the record pages keep it', () => {
  assert.equal(isToolPage('/replay'), true);
  assert.equal(isToolPage('/patrones'), true);
  assert.equal(isToolPage('/tacticas/nueva'), true);
  assert.equal(isToolPage('/replay/playlists'), false);
  assert.equal(isToolPage('/equipos/abc'), false);
  assert.equal(isToolPage('/partidas/abc'), false);
  assert.equal(isToolPage('/replayx'), false);
});
