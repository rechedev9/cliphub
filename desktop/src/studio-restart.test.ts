import assert from 'node:assert/strict';
import test from 'node:test';
import { confirmStudioRestart, type StudioRestartHost } from './studio-restart.ts';

test('restart with work in progress asks before relaunching', async () => {
  let relaunched = false;
  let asked = 0;
  const host: StudioRestartHost = {
    runningWork: async () => 'render',
    confirm: async () => {
      asked += 1;
      return false;
    },
    relaunch: () => {
      relaunched = true;
    },
  };
  assert.equal(await confirmStudioRestart(host), false);
  assert.equal(asked, 1);
  assert.equal(relaunched, false);
  host.confirm = async () => true;
  assert.equal(await confirmStudioRestart(host), true);
  assert.equal(relaunched, true);
});

test('restart with nothing running relaunches without asking', async () => {
  let asked = 0;
  let relaunched = false;
  const host: StudioRestartHost = {
    runningWork: async () => null,
    confirm: async () => {
      asked += 1;
      return false;
    },
    relaunch: () => {
      relaunched = true;
    },
  };
  assert.equal(await confirmStudioRestart(host), true);
  assert.equal(asked, 0);
  assert.equal(relaunched, true);
});
