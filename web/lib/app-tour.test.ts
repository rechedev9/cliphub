import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { CLIPMIND_CHAPTERS, STUDIO_CHAPTERS, tourChaptersFor } from './app-tour.ts';
import { RETIRED_ROUTES, sectionForPath } from './nav.ts';

function linkPath(href: string): string {
  return href.split(/[?#]/)[0] ?? href;
}

test('guide: no chapter links to a retired route or outside the rail', () => {
  const retired = new Set<string>(Object.keys(RETIRED_ROUTES));
  for (const chapter of [...STUDIO_CHAPTERS, ...CLIPMIND_CHAPTERS]) {
    if (chapter.link === undefined) continue;
    assert.equal(retired.has(linkPath(chapter.link.href)), false, `${chapter.id} → ${chapter.link.href}`);
    assert.ok(sectionForPath(linkPath(chapter.link.href)), chapter.id);
  }
});

test('guide: Studio covers the three creation paths with at most three pictures that exist', () => {
  const chapters = tourChaptersFor('desktop');
  assert.deepEqual(chapters.map((chapter) => chapter.id), ['full', 'short', 'streams']);
  for (const chapter of STUDIO_CHAPTERS) {
    assert.ok(chapter.pictures.length > 0 && chapter.pictures.length <= 3, chapter.id);
    for (const picture of chapter.pictures) {
      assert.ok(picture.alt !== '' && picture.caption !== '', picture.src);
      assert.ok(existsSync(path.join(import.meta.dirname, '../public', picture.src)), picture.src);
    }
  }
});

test('guide: ClipMind shows only what ClipMind has', () => {
  const chapters = tourChaptersFor('web');
  assert.deepEqual(chapters.map((chapter) => chapter.id), [
    'welcome', 'matches', 'replay', 'patterns', 'teams', 'players', 'ranking', 'libreta', 'tactics', 'pro-lineups', 'reports', 'settings',
  ]);
  const copy = chapters
    .flatMap((chapter) => ('points' in chapter ? [chapter.lead, ...chapter.points.map((point) => point.text)] : []))
    .join(' ');
  assert.doesNotMatch(copy, /HLAE|Studio|en este PC|Almacenamiento|Mis vídeos|graba|Short/);
});
