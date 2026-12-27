import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import * as path from 'node:path';

const electron: unknown = createRequire(path.join(process.cwd(), 'package.json'))('electron');

test('the data folder tests pass on the Node that Studio runs, which differs from the Node of the other tests', {
  skip: process.versions.electron !== undefined,
}, () => {
  assert.ok(typeof electron === 'string');
  const env: NodeJS.ProcessEnv = { ...process.env, ELECTRON_RUN_AS_NODE: '1' };
  delete env.NODE_TEST_CONTEXT;
  delete env.NODE_OPTIONS;
  const run = spawnSync(electron, ['--no-warnings', '--test', path.join('src', 'data-folder.test.ts')], { env, encoding: 'utf8' });

  assert.equal(run.status, 0, `${run.stdout}${run.stderr}`);
});
