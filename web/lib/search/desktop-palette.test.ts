import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  DESKTOP_PALETTE_GROUP_LABEL,
  desktopPaletteEntityRows,
  desktopPaletteLocalRows,
} from './desktop-palette.ts';

test('desktop palette: lists creation actions by default and contains zero ClipMind/Partidas items', () => {
  const rows = desktopPaletteLocalRows('');
  assert.ok(rows.length >= 6);
  const combined = rows.map((row) => `${row.title} ${row.subtitle} ${row.href}`).join(' ');
  assert.doesNotMatch(combined, /Partidas|Libreta|Lineup|Tácticas|Informes|Consejos|\/ideas|\/partidas/);
});

test('desktop palette: matches actions, sections, videos, demos, streams, and FACEIT players', () => {
  assert.equal(desktopPaletteLocalRows('twitch')[0]?.href, '/streams');
  assert.equal(desktopPaletteLocalRows('inicio')[0]?.href, '/inicio');

  const entities = desktopPaletteEntityRows('mirage', {
    videos: [
      {
        id: 'vid-1',
        title: 'Clutch 1v3 Mirage',
        map: 'de_mirage',
        score: '13-9',
        mode: 'music',
        status: 'ready',
        createdAt: 1000,
        editConfig: {
          format: 'short-9x16',
          killEffect: 'clean',
          transition: 'cut',
          intro: false,
          outro: false,
          hookText: false,
          killCounter: false,
          matchRecap: false,
          voiceComms: false,
          nativeHud: false,
          coverStrategy: 'generated-gameplay',
        },
      },
    ],
    matches: [
      {
        id: 'job-1',
        map: 'de_mirage',
        score: '13-11',
        playedAt: '2026-12-01T12:00:00Z',
        stats: { kills: 22, deaths: 14, assists: 5, mvps: 3, kd: 1.57 },
        decentPlays: 4,
        player: 's1mple',
        status: 'scanned',
      },
    ],
    streams: [
      {
        id: 'str-1',
        status: 'ready',
        title: 'Directo Mirage FACEIT',
        source_kind: 'vod',
        created_at: '2026-12-01T12:00:00Z',
      },
    ],
    faceitPlayers: [
      {
        id: 'p-1',
        nickname: 'MirageKing',
        profile_url: 'https://www.faceit.com/en/players/MirageKing',
        country: 'es',
        skill_level: 10,
        elo: 2650,
      },
    ],
  });

  assert.deepEqual(
    entities.map((row) => row.group),
    ['video', 'demo', 'stream', 'faceit'],
  );
  assert.equal(entities[0]?.href, '/mis-videos?visor=demo%3Avid-1');
  assert.equal(entities[1]?.href, '/shorts?job=job-1');
  assert.equal(entities[2]?.href, '/streams/str-1');
  assert.equal(entities[3]?.href, '/jugadores/faceit?jugador=p-1');
  assert.equal(DESKTOP_PALETTE_GROUP_LABEL.video, 'Vídeos');
});
