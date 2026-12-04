import { execFile, spawnSync } from 'node:child_process';
import * as path from 'node:path';
import { PRODUCT_NAME } from './product-name.ts';

export interface RunningProcess {
  pid: number;
  parentPid: number;
  executablePath: string | null;
}

export interface OrphanPaths {
  orchestratorExe: string;
  studioExe: string;
}

export interface OrphanCloseResult {
  closed: number[];
  failed: { pid: number; error: string }[];
}

export interface CloseOrphansOptions extends OrphanPaths {
  listProcesses?: () => Promise<RunningProcess[]>;
  closeTree?: (pid: number) => void;
}

function samePath(a: string | null, b: string): boolean {
  if (a === null) return false;
  return path.win32.normalize(a).toLowerCase() === path.win32.normalize(b).toLowerCase();
}

export function findOrphanOrchestrators(processes: RunningProcess[], paths: OrphanPaths): number[] {
  const studios = new Set(processes.filter((p) => samePath(p.executablePath, paths.studioExe)).map((p) => p.pid));
  return processes
    .filter((p) => samePath(p.executablePath, paths.orchestratorExe) && !studios.has(p.parentPid))
    .map((p) => p.pid);
}

export function parseProcessList(json: string): RunningProcess[] {
  if (json.trim() === '') return [];
  const parsed: unknown = JSON.parse(json);
  const rows = Array.isArray(parsed) ? parsed : [parsed];
  return rows.flatMap((row: unknown) => {
    if (typeof row !== 'object' || row === null || !('ProcessId' in row) || !('ParentProcessId' in row)) return [];
    const { ProcessId, ParentProcessId } = row;
    const executablePath = 'ExecutablePath' in row && typeof row.ExecutablePath === 'string' ? row.ExecutablePath : null;
    if (typeof ProcessId !== 'number' || typeof ParentProcessId !== 'number') return [];
    return [{ pid: ProcessId, parentPid: ParentProcessId, executablePath }];
  });
}

export function listWindowsProcesses(): Promise<RunningProcess[]> {
  const script = 'Get-CimInstance Win32_Process | Select-Object ProcessId,ParentProcessId,ExecutablePath | ConvertTo-Json -Compress';
  return new Promise((resolve, reject) => {
    execFile(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-Command', script],
      { windowsHide: true, timeout: 20_000, maxBuffer: 16 * 1024 * 1024 },
      (error, stdout) => {
        if (error) {
          reject(error);
          return;
        }
        try {
          resolve(parseProcessList(stdout));
        } catch (parseError) {
          reject(parseError instanceof Error ? parseError : new Error(String(parseError)));
        }
      },
    );
  });
}

function closeWindowsTree(pid: number): void {
  const result = spawnSync('taskkill', ['/pid', String(pid), '/T', '/F'], { encoding: 'utf8', windowsHide: true });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error(result.stderr.trim() || `taskkill exited ${result.status}`);
}

export async function closeOrphanOrchestrators(options: CloseOrphansOptions): Promise<OrphanCloseResult> {
  const processes = await (options.listProcesses ?? listWindowsProcesses)();
  const closeTree = options.closeTree ?? closeWindowsTree;
  const result: OrphanCloseResult = { closed: [], failed: [] };
  for (const pid of findOrphanOrchestrators(processes, options)) {
    try {
      closeTree(pid);
      result.closed.push(pid);
    } catch (error) {
      result.failed.push({ pid, error: error instanceof Error ? error.message : String(error) });
    }
  }
  return result;
}

export interface OrphanErrorScreen {
  title: string;
  hint: string;
  offerCloseOrphans: boolean;
}

export interface OrphanBootActionsOptions extends OrphanPaths {
  enabled: boolean;
  idle: () => boolean;
  logLine: (text: string) => void;
  recordError: (error: { name: string; class: string; message?: unknown }) => void;
  showError: (message: unknown, screen: OrphanErrorScreen) => void;
  retryBoot: () => void;
  listProcesses?: () => Promise<RunningProcess[]>;
  closeTree?: (pid: number) => void;
}

export interface OrphanBootActions {
  offer(err: unknown, title?: string): Promise<void>;
  closeAndRetry(): Promise<void>;
}

export function createOrphanBootActions(options: OrphanBootActionsOptions): OrphanBootActions {
  const listProcesses = options.listProcesses ?? listWindowsProcesses;
  return {
    async offer(err, title) {
      if (!options.enabled) return;
      let orphans: number[];
      try {
        orphans = findOrphanOrchestrators(await listProcesses(), options);
      } catch (error) {
        options.logLine(`[boot] could not look for an old ${PRODUCT_NAME} process: ${String(error)}\n`);
        return;
      }
      if (orphans.length === 0 || !options.idle()) return;
      options.logLine(`[boot] an old ${PRODUCT_NAME} process holds the data: ${orphans.join(', ')}\n`);
      options.recordError({ name: 'desktop.boot_orphan_found', class: 'orphan_orchestrator' });
      options.showError(err, {
        title: title ?? `Un ${PRODUCT_NAME} anterior sigue abierto`,
        hint: `Un proceso de ${PRODUCT_NAME} que no se cerró bien retiene tus datos. Ciérralo y vuelve a intentarlo.`,
        offerCloseOrphans: true,
      });
    },
    async closeAndRetry() {
      if (!options.idle()) return;
      options.showError(`${PRODUCT_NAME} arrancará de nuevo en cuanto termine.`, { title: 'Cerrando el proceso anterior…', hint: '', offerCloseOrphans: false });
      try {
        const result = await closeOrphanOrchestrators({ ...options, listProcesses });
        options.logLine(`[boot] closed old ${PRODUCT_NAME} processes: ${result.closed.join(', ') || 'none'}\n`);
        if (result.failed.length > 0) throw new Error(result.failed.map((f) => `PID ${f.pid}: ${f.error}`).join('; '));
      } catch (error) {
        options.logLine(`[boot] could not close the old ${PRODUCT_NAME} process: ${String(error)}\n`);
        options.recordError({ name: 'desktop.orphan_close_failed', class: 'orphan_close_failed', message: error });
        options.showError(`No se pudo cerrar el proceso anterior de ${PRODUCT_NAME}: ${String(error)}`, {
          title: 'No se pudo cerrar el proceso anterior',
          hint: `Ciérralo en el Administrador de tareas (zv-orchestrator.exe) o reinicia Windows, y vuelve a abrir ${PRODUCT_NAME}.`,
          offerCloseOrphans: true,
        });
        return;
      }
      options.retryBoot();
    },
  };
}
