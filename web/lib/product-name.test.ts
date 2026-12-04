import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import { brandName, PRODUCT_NAME } from './product-name.ts';

const WEB_ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const SCANNED = ['app', 'components', 'hooks', 'lib', 'types', 'public'];
const TEXT_FILE = /\.(?:tsx?|jsx?|css|html|svg|json|webmanifest)$/;
const TEST_FILE = /\.test\.tsx?$/;
const OLD_NAME = /ClipHub\s+Studio/g;

const ALLOWED: Readonly<Record<string, readonly RegExp[]>> = {
  'lib/api/mock.ts': [/AppData\/Roaming\/ClipHub Studio\/data/g],
  'lib/app-tour.ts': [/Guía de ClipHub Studio/g, /ClipHub Studio convierte una demo/g, /ClipHub Studio trae su propia copia de HLAE/g],
};

function sourceFiles(directory: string): string[] {
  if (!fs.existsSync(directory)) return [];
  return fs.readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(directory, entry.name);
    if (entry.isDirectory()) return sourceFiles(full);
    return TEXT_FILE.test(entry.name) && !TEST_FILE.test(entry.name) ? [full] : [];
  });
}

test('the desktop UI never shows the old product name', () => {
  const offenders = SCANNED.flatMap((folder) => sourceFiles(path.join(WEB_ROOT, folder))).flatMap((file) => {
    const name = path.relative(WEB_ROOT, file).replaceAll('\\', '/');
    const text = (ALLOWED[name] ?? []).reduce((rest, allowed) => rest.replace(allowed, ''), fs.readFileSync(file, 'utf8'));
    return [...text.matchAll(OLD_NAME)].map((match) => `${name}:${text.slice(0, match.index).split('\n').length}`);
  });
  assert.deepEqual(offenders, [], `the product is called ${PRODUCT_NAME}; use PRODUCT_NAME or BRAND_NAME from lib/product-name.ts`);
});

test('the desktop edition takes the new brand and ClipHub Strats keeps its own', () => {
  assert.equal(brandName('desktop'), 'SocialPro Studio');
  assert.equal(brandName('web'), 'ClipHub');
});
