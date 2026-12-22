import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { test } from 'node:test';
import { runCaptureFix, savedCS2Environment, type CaptureFixHost } from './capture-fix.ts';

test('a located cs2.exe reaches the next boot and any other file is refused', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'capture-fix-'));
  const cs2 = path.join(dir, 'cs2.exe');
  const other = path.join(dir, 'evil.exe');
  fs.writeFileSync(cs2, '');
  fs.writeFileSync(other, '');
  let restarts = 0;
  let picked = other;
  const host: CaptureFixHost = {
    savedCS2File: path.join(dir, 'saved.txt'),
    pickCS2: async () => picked,
    openSteam: async () => {},
    restart: async () => { restarts += 1; },
    logLine: () => {},
  };
  assert.equal((await runCaptureFix('locate-cs2', host)).ok, false);
  assert.deepEqual(savedCS2Environment(host.savedCS2File, {}), {});
  assert.equal(restarts, 0);
  picked = cs2;
  assert.equal((await runCaptureFix('locate-cs2', host)).ok, true);
  assert.deepEqual(savedCS2Environment(host.savedCS2File, {}), { ZV_CS2_PATH: cs2 });
  assert.deepEqual(savedCS2Environment(host.savedCS2File, { ZV_CS2_PATH: cs2 }), {});
  assert.deepEqual(savedCS2Environment(host.savedCS2File, { ZV_CS2_PATH: path.join(dir, 'gone', 'cs2.exe') }), { ZV_CS2_PATH: cs2 });
  assert.equal(restarts, 1);
  fs.rmSync(dir, { recursive: true, force: true });
});
