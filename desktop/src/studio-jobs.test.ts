import assert from 'node:assert/strict';
import test from 'node:test';
import { closeWorkers, findStrayWorkers, tasklistWorkers } from './studio-jobs.ts';

const IDLE = '"System Idle Process","0","Services","0","8 K"\r\n"zv-orchestrator.exe","4120","Console","1","40.120 K"\r\n"cs2.exe","9000","Console","1","2.000.000 K"\r\n';

test('tasklist names the capture and render workers with their PIDs; the orchestrator and the game are not workers', () => {
  assert.deepEqual(tasklistWorkers(IDLE), []);
  assert.deepEqual(
    tasklistWorkers(`${IDLE}"zv-recorder.exe","5000","Console","1","30.000 K"\r\n"ZV-EDITOR.EXE","5001","Console","1","30.000 K"\r\n`),
    [{ image: 'zv-recorder.exe', pid: 5000 }, { image: 'zv-editor.exe', pid: 5001 }],
  );
  assert.deepEqual(tasklistWorkers('"my-zv-editor.exe.bak","1","Console","1","1 K"\r\n'), []);
});

test('a process list that cannot be read finds no worker and reports why, so it never blocks an update', async () => {
  const failures: string[] = [];
  const found = await findStrayWorkers(async () => { throw new Error('tasklist failed'); }, (error) => failures.push(error));
  assert.deepEqual(found, []);
  assert.equal(failures.length, 1);
  assert.match(failures[0] ?? '', /tasklist failed/);
});

test('closing workers returns the ones that are still running', async () => {
  const killed: number[] = [];
  const left = await closeWorkers(
    [{ image: 'zv-editor.exe', pid: 1 }, { image: 'zv-recorder.exe', pid: 2 }],
    async (pid) => {
      killed.push(pid);
      if (pid === 2) throw new Error('Access denied');
    },
  );
  assert.deepEqual(killed, [1, 2]);
  assert.deepEqual(left, [{ image: 'zv-recorder.exe', pid: 2 }]);
});
