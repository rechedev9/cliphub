import test from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import { PINNED_HLAE_TOOL } from './hlae-tool.ts';

test('pins the HLAE release', () => {
  assert.deepEqual(PINNED_HLAE_TOOL, {
    version: '2.194.0',
    archiveName: 'hlae_2_194_0.zip',
    url: 'https://github.com/advancedfx/advancedfx/releases/download/v2.194.0/hlae_2_194_0.zip',
    sha256: '82c3d4649ffcf9de93e1bc266061299280489ff465f9f2e6a38ac1877386eda1',
    treeSha256: 'f3fba33e8eb030610d78d1f7aae4334062b9089e5f1449db52222d00f1748c15',
    kind: 'zip',
    exeRel: 'HLAE.exe',
    timeoutMs: 90_000,
  });
});

test('runtime and packaging use the same HLAE pin', () => {
  const manifest = JSON.parse(
    fs.readFileSync(new URL('./hlae-tool.json', import.meta.url), 'utf8'),
  );
  const { kind, ...runtimeManifest } = PINNED_HLAE_TOOL;

  assert.equal(kind, 'zip');
  assert.deepEqual(runtimeManifest, manifest);
});
