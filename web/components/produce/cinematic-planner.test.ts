import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { QueryClientProvider } from '@tanstack/react-query';
import { AppRouterContext, type AppRouterInstance } from 'next/dist/shared/lib/app-router-context.shared-runtime.js';
import { PathnameContext } from 'next/dist/shared/lib/hooks-client-context.shared-runtime.js';
import { createElement, type ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import ts from 'studio-typescript-parser';
import { parseCinematicProposal, type CinematicPlan } from '../../lib/produce/cinematic.ts';
import { parseCinematicRun, type CinematicRunState } from '../../lib/produce/cinematic-run.ts';
import { createStudioQueryClient } from '../../lib/studio-query/query-client.ts';
import { studioQueryKeys } from '../../lib/studio-query/query-keys.ts';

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

const { CinematicPlanner } = await import('./cinematic-planner.tsx');

const ROUTER: AppRouterInstance = {
  bfcacheId: 'test',
  back() {},
  forward() {},
  refresh() {},
  push() {},
  replace() {},
  prefetch() {},
};

const JOB = 'demo';
const OPTIONS = { round: null, songId: null, intensity: 'media', cards: true, counter: false } as const;

function planOf(planos: number): CinematicPlan {
  const proposal = parseCinematicProposal({
    rounds: [{ round: 7, bajas: 2 }],
    plan: {
      options: { round: 7 },
      bpm: 120,
      output_fps: 60,
      total_frames: 600,
      planos: Array.from({ length: planos }, (_, index) => ({
        camera: index % 2 === 0 ? 'frontal' : 'pov',
        frame_start: index * 60,
        frame_end: (index + 1) * 60,
      })),
      accents: [{ frame: 60, victims: ['rival'] }],
      cards: [],
      notices: [],
    },
  });
  assert.ok(proposal);
  return proposal.plan;
}

function runOf(change: Partial<CinematicRunState> = {}): CinematicRunState {
  let status = 'done';
  if (change.active) status = 'running';
  else if (change.failed) status = 'failed';
  return parseCinematicRun({
    run: {
      status,
      phase: change.phase ?? null,
      error: change.error ?? '',
      preview: change.isPreview === true,
      options: { round: change.round === undefined ? 7 : change.round },
    },
    videos: (change.videos ?? []).map((video) => ({ round: video.round, created_at: video.createdAt })),
    recorded: change.recorded ?? [],
    preview: change.preview ? { round: change.preview.round, created_at: change.preview.createdAt } : null,
  });
}

function render(jobId: string, seeded?: { plan?: CinematicPlan; run?: CinematicRunState }): string {
  const queryClient = createStudioQueryClient();
  if (seeded?.plan) queryClient.setQueryData(studioQueryKeys.demos.cinematicPlan(jobId, OPTIONS), { rounds: [{ round: 7, bajas: 2 }], plan: seeded.plan });
  if (seeded?.run) queryClient.setQueryData(studioQueryKeys.demos.cinematicRun(jobId), seeded.run);
  const screen: ReactElement = createElement(CinematicPlanner, { jobId, stepper: null, topBanner: null });
  try {
    return renderToStaticMarkup(
      createElement(
        QueryClientProvider,
        { client: queryClient },
        createElement(
          AppRouterContext,
          { value: ROUTER },
          createElement(PathnameContext, { value: '/videos-largos/demo' }, screen),
        ),
      ),
    );
  } finally {
    queryClient.clear();
  }
}

test('while the plan loads the round select says it is loading and create waits', () => {
  const markup = render(JOB);
  assert.match(markup, /data-slot="ds-creation-actions"/);
  assert.match(markup, /Preparando el plan/);
  assert.match(markup, /<option value=""[^>]*>Cargando rondas<\/option>/);
  assert.match(markup, /aria-label="Preparando el plan"/);
  assert.match(markup, /<button[^>]*disabled=""[^>]*>Crear Cinemática<\/button>/);
});

test('the shot list stays closed under its control and the actions card is always there', () => {
  const markup = render(JOB, { plan: planOf(23) });
  assert.match(markup, /data-slot="ds-creation-actions"/);
  assert.match(markup, /Ver los 23 planos/);
  assert.doesNotMatch(markup, /<details[^>]* open/);
  assert.match(markup, /<details[^>]*>.*?<summary[^>]*>.*?Ver los 23 planos.*?<\/summary>.*?<ol aria-label="Planos"/s);
  assert.match(markup, /CS2 se abrirá a pantalla completa para grabar\./);
  assert.match(markup, /Ronda 7 · 2 bajas/);
  assert.doesNotMatch(markup, /<button[^>]*disabled=""[^>]*>Crear Cinemática<\/button>/);
});

test('the shot control speaks in singular for one shot', () => {
  const markup = render(JOB, { plan: planOf(1) });
  assert.match(markup, /Ver el plano/);
  assert.doesNotMatch(markup, /Ver los 1 planos/);
});

test('a running Cinemática shows its phase and Cancelar in the actions card', () => {
  const markup = render(JOB, {
    plan: planOf(2),
    run: runOf({ active: true, phase: 'capturing_pov' }),
  });
  assert.match(markup, /Creando la Cinemática/);
  assert.match(markup, /Grabando el POV/);
  assert.match(markup, /aria-current="step"[^>]*>Grabando el POV/);
  assert.match(markup, /Cancelar/);
  assert.doesNotMatch(markup, /<button[^>]*>Crear Cinemática<\/button>/);
});

test('a failed Cinemática shows the reason and Reintentar, and the finished video sits above the shot list', () => {
  const failed = render(JOB, { plan: planOf(2), run: runOf({ failed: true, round: 7 }) });
  assert.match(failed, /La última Cinemática no terminó\. Al reintentar se aprovecha lo ya grabado\./);
  assert.match(failed, /<button[^>]*>Reintentar<\/button>/);

  const finished = render(JOB, {
    plan: planOf(2),
    run: runOf({ videos: [{ round: 7, createdAt: '2026-12-29T10:00:00Z' }] }),
  });
  assert.match(finished, /<video[^>]*src="\/api\/demos\/demo\/cinematic\/videos\/7\?v=2026-12-29T10%3A00%3A00Z"/);
  assert.match(finished, /Ver en Mis vídeos/);
  assert.ok(finished.indexOf('<video') < finished.indexOf('Ver los 2 planos'));
});
