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
import { createStudioQueryClient } from '../../lib/studio-query/query-client.ts';
import type { DesktopShellProps } from './desktop-shell.tsx';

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

const { DesktopShell } = await import('./desktop-shell.tsx');
const { RouteTitleProvider } = await import('../shell/route-title.tsx');
const { InfoTip } = await import('../analysis/info-tip.tsx');

const ROUTER: AppRouterInstance = {
  bfcacheId: 'test',
  back() {},
  forward() {},
  refresh() {},
  push() {},
  replace() {},
  prefetch() {},
};

function renderInShell(content: ReactElement): string {
  const queryClient = createStudioQueryClient();
  const shellProps: DesktopShellProps = { defaultSidebarOpen: true, children: content };
  const shell = createElement(DesktopShell, shellProps);
  const titled = createElement(RouteTitleProvider, null, shell);
  const queried = createElement(QueryClientProvider, { client: queryClient }, titled);
  const located = createElement(PathnameContext, { value: '/equipos' }, queried);
  try {
    return renderToStaticMarkup(createElement(AppRouterContext, { value: ROUTER }, located));
  } finally {
    queryClient.clear();
  }
}

test('a page with a tooltip renders inside the desktop shell', () => {
  const markup = renderInShell(createElement(InfoTip, { label: 'Rating', text: 'Media por ronda' }));
  assert.match(markup, /data-slot="tooltip-trigger"/);
});
