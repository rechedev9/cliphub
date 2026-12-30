import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { QueryClientProvider } from '@tanstack/react-query';
import { createElement, type ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import ts from 'studio-typescript-parser';
import { createStudioQueryClient } from '../../lib/studio-query/query-client.ts';
import type { StreamEditPlan, StreamRenderState, StreamVariant } from '../../lib/api/streams.ts';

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

const { StreamCreating } = await import('./stream-creating.tsx');

function plan(count: number, variant: StreamVariant): StreamEditPlan {
  return {
    schema_version: '1.1',
    variant,
    clips: Array.from({ length: count }, (_, index) => ({
      id: `clip-${index + 1}`,
      start_seconds: index * 10,
      end_seconds: index * 10 + 8,
      title: `Jugada ${index + 1}`,
    })),
  };
}

function renderCreating(editPlan: StreamEditPlan, renderState: StreamRenderState | null): string {
  const queryClient = createStudioQueryClient();
  const element: ReactElement = createElement(StreamCreating, { jobId: 'job-1', plan: editPlan, renderState });
  try {
    return renderToStaticMarkup(createElement(QueryClientProvider, { client: queryClient }, element));
  } finally {
    queryClient.clear();
  }
}

test('progress, help and actions sit together before the compact frames', () => {
  for (const count of [1, 2, 10]) {
    for (const variant of ['streamer-vertical-stack-40-60', 'streamer-landscape-16x9'] as const) {
      const markup = renderCreating(plan(count, variant), {
        status: 'rendering',
        videos: [],
        render_progress: { variant, percent: 38.4, clip: 1, clips: count },
      });
      const statusAt = markup.indexOf('role="status"');
      const helpAt = markup.indexOf('Studio está cortando el stream y montando el vídeo.');
      const primaryAt = markup.indexOf('Seguir en Mis vídeos');
      const cancelAt = markup.indexOf('Cancelar</button>');
      const phonesAt = markup.indexOf('<ul');
      assert.ok(statusAt > 0);
      assert.ok(statusAt < helpAt && helpAt < primaryAt && primaryAt < cancelAt && cancelAt < phonesAt);
      assert.match(markup, /Short 1 de \d+/);
      assert.match(markup, /38 %/);
    }
  }
});

test('queued state says why it waits without a working animation', () => {
  const markup = renderCreating(plan(2, 'streamer-vertical-stack-40-60'), null);
  assert.doesNotMatch(markup, /studio-indeterminate/);
  assert.match(markup, /En cola: empezará cuando termine el trabajo que Studio tiene en marcha\./);
});
