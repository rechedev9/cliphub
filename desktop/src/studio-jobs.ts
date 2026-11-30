import { execFile } from 'node:child_process';

const WORKER_IMAGES: ReadonlySet<string> = new Set(['zv-recorder.exe', 'zv-editor.exe']);

export interface StrayWorker {
  image: string;
  pid: number;
}

export function tasklistWorkers(csv: string): StrayWorker[] {
  const workers: StrayWorker[] = [];
  for (const line of csv.split(/\r?\n/)) {
    const match = /^"([^"]+)","(\d+)"/.exec(line);
    if (match === null) continue;
    const image = match[1].toLowerCase();
    if (WORKER_IMAGES.has(image)) workers.push({ image, pid: Number(match[2]) });
  }
  return workers;
}

function readTasklist(): Promise<string> {
  return new Promise((resolve, reject) => {
    execFile('tasklist', ['/FO', 'CSV', '/NH'], { windowsHide: true, timeout: 10_000 }, (error, stdout) => {
      if (error !== null) reject(error);
      else resolve(stdout);
    });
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

export async function findStrayWorkers(
  list: () => Promise<string> = readTasklist,
  onError: (error: string) => void = () => {},
): Promise<StrayWorker[]> {
  try {
    return tasklistWorkers(await list());
  } catch (err) {
    onError(`tasklist: ${String(err)}`);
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
