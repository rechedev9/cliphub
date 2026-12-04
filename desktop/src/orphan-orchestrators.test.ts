import test from 'node:test';
import assert from 'node:assert/strict';
import {
  closeOrphanOrchestrators,
  createOrphanBootActions,
  findOrphanOrchestrators,
  parseProcessList,
  type RunningProcess,
} from './orphan-orchestrators.ts';

const orchestratorExe = String.raw`C:\Users\player\AppData\Local\Programs\ClipHub Studio\resources\bin\zv-orchestrator.exe`;
const studioExe = String.raw`C:\Users\player\AppData\Local\Programs\ClipHub Studio\ClipHub Studio.exe`;

const processes: RunningProcess[] = [
  { pid: 10, parentPid: 1, executablePath: studioExe },
  { pid: 11, parentPid: 10, executablePath: orchestratorExe },
  { pid: 20, parentPid: 999, executablePath: orchestratorExe.toUpperCase() },
  { pid: 30, parentPid: 999, executablePath: String.raw`C:\dev\cliphub\bin\zv-orchestrator.exe` },
  { pid: 40, parentPid: 999, executablePath: null },
];

test('an orchestrator whose Studio is gone is an orphan, a live Studio child is not', () => {
  assert.deepEqual(findOrphanOrchestrators(processes, { orchestratorExe, studioExe }), [20]);
});

test('reads the Windows process list, with one process or many', () => {
  assert.deepEqual(
    parseProcessList(JSON.stringify([
      { ProcessId: 11, ParentProcessId: 10, ExecutablePath: String.raw`C:\a.exe` },
      { ProcessId: 4, ParentProcessId: 0, ExecutablePath: null },
    ])),
    [
      { pid: 11, parentPid: 10, executablePath: String.raw`C:\a.exe` },
      { pid: 4, parentPid: 0, executablePath: null },
    ],
  );
  assert.deepEqual(parseProcessList(JSON.stringify({ ProcessId: 11, ParentProcessId: 10, ExecutablePath: String.raw`C:\a.exe` })), [
    { pid: 11, parentPid: 10, executablePath: String.raw`C:\a.exe` },
  ]);
  assert.deepEqual(parseProcessList(''), []);
});

test('closes every orphan tree and names the ones Windows refused', async () => {
  const killed: number[] = [];
  const result = await closeOrphanOrchestrators({
    orchestratorExe,
    studioExe,
    listProcesses: async () => [...processes, { pid: 21, parentPid: 998, executablePath: orchestratorExe }],
    closeTree: (pid) => {
      killed.push(pid);
      if (pid === 21) throw new Error('Acceso denegado');
    },
  });

  assert.deepEqual(killed, [20, 21]);
  assert.deepEqual(result.closed, [20]);
  assert.deepEqual(result.failed, [{ pid: 21, error: 'Acceso denegado' }]);
});

function bootActions(overrides: { idle?: boolean; closeTree?: (pid: number) => void } = {}) {
  const screens: { title: string | undefined; offerCloseOrphans: boolean }[] = [];
  const errors: string[] = [];
  const closed: number[] = [];
  let retries = 0;
  const actions = createOrphanBootActions({
    orchestratorExe,
    studioExe,
    enabled: true,
    idle: () => overrides.idle ?? true,
    logLine: () => {},
    recordError: (error) => errors.push(error.name),
    showError: (_message, screen) => screens.push({ title: screen.title, offerCloseOrphans: screen.offerCloseOrphans }),
    retryBoot: () => { retries += 1; },
    listProcesses: async () => processes,
    closeTree: overrides.closeTree ?? ((pid) => { closed.push(pid); }),
  });
  return { actions, screens, errors, closed, retries: () => retries };
}

test('a boot failure with an old ClipHub process offers to close it', async () => {
  const boot = bootActions();
  await boot.actions.offer(new Error('orchestrator terminó inesperadamente (código 1)'));

  assert.deepEqual(boot.screens, [{ title: 'Un SocialPro Studio anterior sigue abierto', offerCloseOrphans: true }]);
  assert.deepEqual(boot.errors, ['desktop.boot_orphan_found']);
});

test('no offer once a new boot has started', async () => {
  const boot = bootActions({ idle: false });
  await boot.actions.offer(new Error('boot failed'));

  assert.deepEqual(boot.screens, []);
});

test('closing the old process boots again', async () => {
  const boot = bootActions();
  await boot.actions.closeAndRetry();

  assert.deepEqual(boot.closed, [20]);
  assert.equal(boot.retries(), 1);
  assert.deepEqual(boot.screens.map((s) => s.title), ['Cerrando el proceso anterior…']);
});

test('a refused close names the cause and keeps the action', async () => {
  const boot = bootActions({ closeTree: () => { throw new Error('Acceso denegado'); } });
  await boot.actions.closeAndRetry();

  assert.equal(boot.retries(), 0);
  assert.deepEqual(boot.errors, ['desktop.orphan_close_failed']);
  assert.deepEqual(boot.screens.at(-1), { title: 'No se pudo cerrar el proceso anterior', offerCloseOrphans: true });
});
