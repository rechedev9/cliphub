import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import { PRODUCT_NAME } from './product-name.ts';

const DESKTOP_ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const TEST_FILE = /\.test\.(?:ts|mjs)$/;
const OLD_NAME = /(?:ClipHub|SocialPro)\s+Studio/;

const manifest = JSON.parse(fs.readFileSync(path.join(DESKTOP_ROOT, 'package.json'), 'utf8'));

const PINNED = 'it is an internal identifier: changing it empties the profile of current users and breaks auto-update (ADR-001 in docs/shaping/socialpro-studio.md: Fragor Studio changes the visible brand only)';

test('the identifiers that hold user profiles and updates are pinned', () => {
  assert.equal(manifest.name, 'cliphub-studio', `package name names the %APPDATA% profile folder; ${PINNED}`);
  assert.equal(manifest.build.productName, 'ClipHub Studio', `productName names the exe, the install folder and app.getName(); ${PINNED}`);
  assert.equal(manifest.build.appId, 'com.cliphub.studio', `appId; ${PINNED}`);
  assert.equal(manifest.build.artifactName, 'ClipHub.Studio.Setup.${version}.${ext}', `artifactName is what the update feed and the landing read; ${PINNED}`);
});

test('shortcuts, the uninstall entry and the app use the product name', () => {
  assert.equal(manifest.build.nsis.shortcutName, PRODUCT_NAME);
  assert.equal(manifest.build.nsis.uninstallDisplayName, `${PRODUCT_NAME} \${version}`);
});

test('no visible desktop text carries an old product name', () => {
  const sources = fs.readdirSync(path.join(DESKTOP_ROOT, 'src'), { recursive: true, encoding: 'utf8' })
    .filter((name) => name.endsWith('.ts') && !TEST_FILE.test(name))
    .map((name) => path.join('src', name));
  const visibleManifest = JSON.stringify({ ...manifest, build: { ...manifest.build, productName: undefined } });
  const texts = [...sources, 'loading.html', path.join('build', 'installer.nsh')]
    .map((name) => [name, fs.readFileSync(path.join(DESKTOP_ROOT, name), 'utf8')] as const);
  const offenders = [...texts, ['package.json', visibleManifest] as const].filter(([, text]) => OLD_NAME.test(text)).map(([name]) => name);
  assert.deepEqual(offenders, [], `the product is called ${PRODUCT_NAME}; use PRODUCT_NAME from src/product-name.ts`);
});
