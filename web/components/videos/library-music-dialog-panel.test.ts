import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import ts from 'studio-typescript-parser';
import type { Song } from '../../lib/api/types.ts';

const WEB_ROOT = new URL('../../', import.meta.url).href;
const SOURCE_SUFFIXES = ['.ts', '.tsx', '/index.ts'];

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (context.parentURL?.includes('/node_modules/')) return nextResolve(specifier, context);
    if (specifier.startsWith('next/') && !specifier.endsWith('.js')) return nextResolve(`${specifier}.js`, context);
    const isAlias = specifier.startsWith('@/');
    if (!isAlias && !specifier.startsWith('.')) return nextResolve(specifier, context);
    const target = isAlias ? new URL(specifier.slice(2), WEB_ROOT).href : specifier;
    for (const suffix of ['', ...SOURCE_SUFFIXES]) {
      try {
        return nextResolve(target + suffix, context);
      } catch {
        continue;
      }
    }
    return nextResolve(target, context);
  },
  load(url, context, nextLoad) {
    if (!url.endsWith('.tsx')) return nextLoad(url, context);
    const { outputText } = ts.transpileModule(readFileSync(fileURLToPath(url), 'utf8'), {
      compilerOptions: { jsx: ts.JsxEmit.ReactJSX, module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
    });
    return { format: 'module', source: outputText, shortCircuit: true };
  },
});

const { LibraryMusicDialogPanel } = await import('./library-music-dialog-panel.tsx');

const SONGS: Song[] = [
  { id: 'track-1', title: 'Render Distance', artist: 'rock', genre: 'rock', previewUrl: '/music/track-1.mp3', durationSec: 31 },
  { id: 'track-2', title: 'Absolute Zenith', artist: 'rock', genre: 'rock', previewUrl: '/music/track-2.mp3', durationSec: 31 },
];

function renderPanel(overrides: { song?: Song | null; songs?: Song[] | null; error?: string | null } = {}): string {
  const song = overrides.song === undefined ? SONGS[0] : overrides.song;
  return renderToStaticMarkup(
    createElement(LibraryMusicDialogPanel, {
      videoId: 'video-1',
      currentSongId: undefined,
      song: song ?? null,
      songs: overrides.songs === undefined ? SONGS : overrides.songs,
      playingId: null,
      volumePercent: 40,
      gameVolumePercent: 100,
      busy: false,
      ready: true,
      error: overrides.error === undefined ? null : overrides.error,
      briefItems: [
        { label: 'Entrega', value: 'Compilado de jugadas' },
        { label: 'Radar', value: 'No' },
      ],
      onTogglePlay() {},
      onSelectSong() {},
      onChangeVolume() {},
      onChangeGameVolume() {},
      onClearMusic() {},
      onApply() {},
    }),
  );
}

test('technical rows stay collapsed under the video settings disclosure below volume', () => {
  const markup = renderPanel();
  assert.doesNotMatch(markup, /Configuración del render/);
  const volumeAt = markup.indexOf('library-music-volume-video-1');
  const detailsAt = markup.indexOf('<details');
  assert.ok(volumeAt > 0 && detailsAt > volumeAt);
  assert.doesNotMatch(markup, /<details[^>]*\bopen\b/);
  assert.match(markup, /Ajustes del vídeo/);
  assert.match(markup, /Entrega:/);
  assert.match(markup, /Compilado de jugadas/);
});

test('only the middle scrolls and the footer keeps apply and the error visible', () => {
  const markup = renderPanel({ error: 'No se pudo volver a montar el vídeo con la música.' });
  const scrollerAt = markup.indexOf('overflow-y-auto');
  const scrollerEnd = markup.indexOf('flex shrink-0 flex-col gap-3');
  const alertAt = markup.indexOf('role="alert"');
  const footerAt = markup.indexOf('data-slot="ds-dialog-footer"');
  const applyAt = markup.indexOf('Aplicar música');
  assert.ok(scrollerAt > 0 && scrollerEnd > scrollerAt);
  assert.ok(alertAt > scrollerEnd && footerAt > alertAt && applyAt > footerAt);
  assert.match(markup, /No se pudo volver a montar el vídeo con la música\./);
});

test('loading, empty and loaded lists all render inside the scrolling area', () => {
  const loading = renderPanel({ songs: null });
  assert.match(loading, /Cargando música/);
  const empty = renderPanel({ songs: [], song: null });
  assert.match(empty, /No se encontró el catálogo de música/);
  const loaded = renderPanel();
  assert.match(loaded, /Render Distance/);
  assert.match(loaded, /Absolute Zenith/);
  assert.match(loaded, /Elegida/);
});
