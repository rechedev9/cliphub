import { execFile } from 'node:child_process';
import * as path from 'node:path';
import { listWindowsProcesses, type RunningProcess } from './orphan-orchestrators.ts';

const WORKER_IMAGES: ReadonlySet<string> = new Set(['zv-recorder.exe', 'zv-editor.exe', 'ffmpeg.exe', 'ffprobe.exe', 'yt-dlp.exe']);

export interface StrayWorker {
  image: string;
  pid: number;
}

export interface StrayWorkerSource {
  roots: readonly string[];
  list?: () => Promise<RunningProcess[]>;
  onError?: (error: string) => void;
}

function insideRoot(executable: string, root: string): boolean {
  const folder = path.win32.normalize(root).toLowerCase().replace(/\\+$/, '');
  return executable.startsWith(`${folder}\\`);
}

export function studioWorkers(processes: readonly RunningProcess[], roots: readonly string[]): StrayWorker[] {
  return processes.flatMap((process) => {
    if (process.executablePath === null) return [];
    const executable = path.win32.normalize(process.executablePath).toLowerCase();
    const image = path.win32.basename(executable);
    if (!WORKER_IMAGES.has(image) || !roots.some((root) => insideRoot(executable, root))) return [];
    return [{ image, pid: process.pid }];
  });
}

function killTree(pid: number): Promise<void> {
  return new Promise((resolve, reject) => {
    execFile('taskkill', ['/PID', String(pid), '/T', '/F'], { windowsHide: true, timeout: 10_000 }, (error) => {
      if (error !== null) reject(error);
      else resolve();
    });
  });
}

export async function findStrayWorkers(source: StrayWorkerSource): Promise<StrayWorker[]> {
  try {
    return studioWorkers(await (source.list ?? listWindowsProcesses)(), source.roots);
  } catch (err) {
    source.onError?.(`process list: ${String(err)}`);
    return [];
  }
}

export async function closeWorkers(
  workers: readonly StrayWorker[],
  kill: (pid: number) => Promise<void> = killTree,
): Promise<StrayWorker[]> {
  const left: StrayWorker[] = [];
  for (const worker of workers) {
    try {
      await kill(worker.pid);
    } catch {
      left.push(worker);
    }
  }
  return left;
}
