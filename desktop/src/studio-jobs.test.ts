import assert from 'node:assert/strict';
import test from 'node:test';
import { closeWorkers, findStrayWorkers, studioWorkers } from './studio-jobs.ts';
import type { RunningProcess } from './orphan-orchestrators.ts';

const BIN = 'C:\\Program Files\\ClipHub Studio\\resources\\bin';
const TOOLS = 'C:\\Users\\u\\AppData\\Roaming\\cliphub-studio\\tools';
const ROOTS = [BIN, TOOLS];

function proc(pid: number, executablePath: string | null): RunningProcess {
  return { pid, parentPid: 1, executablePath };
}

test('Studio workers are the recorder, the editor, FFmpeg and yt-dlp that Studio ships; the orchestrator and the game are not', () => {
  const found = studioWorkers([
    proc(4120, `${BIN}\\zv-orchestrator.exe`),
    proc(9000, 'C:\\Games\\cs2.exe'),
    proc(5000, `${BIN}\\zv-recorder.exe`),
    proc(5001, `${BIN}\\ZV-EDITOR.EXE`),
    proc(5002, `${TOOLS}\\ffmpeg-n8.1\\bin\\ffmpeg.exe`),
    proc(5003, `${TOOLS}\\yt-dlp.exe`),
    proc(5004, null),
  ], ROOTS);
  assert.deepEqual(found, [
    { image: 'zv-recorder.exe', pid: 5000 },
    { image: 'zv-editor.exe', pid: 5001 },
    { image: 'ffmpeg.exe', pid: 5002 },
    { image: 'yt-dlp.exe', pid: 5003 },
  ]);
});

test('an FFmpeg or zv-editor outside Studio is not Studio work', () => {
  assert.deepEqual(studioWorkers([
    proc(1, 'C:\\ffmpeg\\bin\\ffmpeg.exe'),
    proc(2, 'C:\\dev\\cliphub\\bin\\zv-editor.exe'),
    proc(3, `${BIN}-old\\zv-editor.exe`),
  ], ROOTS), []);
});

test('a process list that cannot be read finds no worker and reports why, so it never blocks an update', async () => {
  const failures: string[] = [];
  const found = await findStrayWorkers({
    roots: ROOTS,
    list: async () => { throw new Error('process list failed'); },
    onError: (error) => failures.push(error),
  });
  assert.deepEqual(found, []);
  assert.equal(failures.length, 1);
  assert.match(failures[0] ?? '', /process list failed/);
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
