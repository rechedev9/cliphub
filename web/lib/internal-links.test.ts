import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { retiredRedirect } from './nav.ts';

const WEB_ROOT = fileURLToPath(new URL('..', import.meta.url));
const APP_ROOT = join(WEB_ROOT, 'app');

function sourceFiles(dir: string): string[] {
  const out: string[] = [];
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) out.push(...sourceFiles(full));
    else if (/\.(ts|tsx)$/.test(name) && !/\.test\.tsx?$/.test(name)) out.push(full);
  }
  return out;
}

type AppRoute = { segments: string[]; isPage: boolean; isCatchAll: boolean };

function routeOf(file: string): AppRoute | null {
  const rel = file.slice(APP_ROOT.length + 1).replace(/\\/g, '/');
  if (!/(^|\/)(page\.tsx|route\.ts)$/.test(rel)) return null;
  const isPage = /(^|\/)page\.tsx$/.test(rel);
  const segments = rel
    .replace(/(^|\/)(page\.tsx|route\.ts)$/, '')
    .split('/')
    .filter((segment) => segment !== '' && !(segment.startsWith('(') && segment.endsWith(')')));
  const isCatchAll = segments.some((segment) => segment.startsWith('[...') || segment.startsWith('[[...'));
  return { segments, isPage, isCatchAll };
}

const ROUTES = sourceFiles(APP_ROOT)
  .map(routeOf)
  .filter((route): route is AppRoute => route !== null)
  .filter((route) => !(route.isPage && route.isCatchAll))
  .map((route) => route.segments);

function matchesRoute(path: string): boolean {
  const link = path.split('/').filter((segment) => segment !== '');
  return ROUTES.some((route) => {
    let index = 0;
    for (const part of route) {
      if (part.startsWith('[[...') && part.endsWith(']]')) return true;
      if (part.startsWith('[...') && part.endsWith(']')) return index < link.length;
      if (index >= link.length) return false;
      const segment = link[index];
      const dynamic = part.startsWith('[') && part.endsWith(']');
      if (!dynamic && !segment.includes('*') && part !== segment) return false;
      index++;
    }
    return index === link.length;
  });
}

type RawLink = { value: string; index: number };

function pushLink(links: RawLink[], value: string | undefined, index: number): void {
  if (value === undefined || !value.startsWith('/') || value.startsWith('//')) return;
  if (/\$\{(string|number|boolean|bigint)\}/.test(value)) return;
  links.push({ value, index });
}

function literal(match: RegExpMatchArray): string | undefined {
  return match.slice(1).find((group) => group !== undefined);
}

function linksIn(source: string): RawLink[] {
  const links: RawLink[] = [];
  const patterns = [
    /\bhref\s*=\s*\{\s*(?:"([^"]*)"|'([^']*)'|`([^`]*)`)\s*\}/g,
    /\bhref\s*=\s*(?:"([^"]*)"|'([^']*)'|`([^`]*)`)/g,
    /\bhref\s*:\s*(?:"([^"]*)"|'([^']*)'|`([^`]*)`)/g,
    /\brouter\.(?:push|replace)\(\s*(?:"([^"]*)"|'([^']*)'|`([^`]*)`)/g,
    /\b[A-Z][A-Z0-9_]*_HREF\s*(?::[^=\n]+)?=\s*(?:"([^"]*)"|'([^']*)'|`([^`]*)`)/g,
  ];
  for (const pattern of patterns) {
    for (const match of source.matchAll(pattern)) pushLink(links, literal(match), match.index ?? 0);
  }
  for (const match of source.matchAll(/\bhref\s*=\s*\{([^{}]*)\}/g)) {
    const expression = match[1] ?? '';
    for (const inner of expression.matchAll(/(?:"([^"]*)"|'([^']*)'|`([^`]*)`)/g)) {
      pushLink(links, literal(inner), match.index ?? 0);
    }
  }
  return links;
}

function linkPath(raw: string): string {
  const withoutHash = raw.split('#')[0];
  const withoutQuery = withoutHash.split('?')[0];
  const dynamic = withoutQuery.replace(/\$\{[^{}]*\}/g, '*');
  return dynamic.length > 1 ? dynamic.replace(/\/+$/, '') : dynamic;
}

test('static internal links point to a page route or a retired route', () => {
  const broken: string[] = [];
  for (const dir of ['app', 'components', 'lib']) {
    for (const file of sourceFiles(join(WEB_ROOT, dir))) {
      const source = readFileSync(file, 'utf8');
      for (const link of linksIn(source)) {
        const path = linkPath(link.value);
        if (matchesRoute(path) || retiredRedirect(path, new URLSearchParams()) !== null) continue;
        const line = source.slice(0, link.index).split('\n').length;
        broken.push(`${relative(WEB_ROOT, file)}:${line} -> ${link.value}`);
      }
    }
  }
  assert.deepEqual(broken, []);
});
