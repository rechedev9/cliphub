import { PRODUCT_NAME } from './product-name.ts';

export type RunningWork = 'capture' | 'render' | 'download';

export const WORK_UNREADABLE = 'unreadable';

export type WorkReading = RunningWork | null | typeof WORK_UNREADABLE;

export interface WorkFetchInit {
  headers: Record<string, string>;
  signal: AbortSignal;
}

export type WorkFetch = (url: string, init: WorkFetchInit) => Promise<{ ok: boolean; json(): Promise<unknown> }>;

export interface OrchestratorTarget {
  orchestratorUrl: string;
  token: string;
}

export interface RunningWorkSource extends OrchestratorTarget {
  fetch: WorkFetch;
  onError?: (error: string) => void;
  timeoutMs?: number;
}

const JOB_WORK: Readonly<Record<string, RunningWork>> = { recording: 'capture', composing: 'render' };
const STREAM_WORK: Readonly<Record<string, RunningWork>> = { rendering: 'render', acquiring: 'download' };
const WORK_RANK: readonly RunningWork[] = ['capture', 'render', 'download'];

const WORK_NAMES: Readonly<Record<RunningWork, string>> = {
  capture: 'una grabación',
  render: 'un render',
  download: 'una descarga',
};

export async function readRunningWork(source: RunningWorkSource): Promise<WorkReading> {
  const [jobs, streams, cinematics] = await Promise.all([
    readStatuses(source, '/api/jobs?limit=100'),
    readStatuses(source, '/api/stream-jobs'),
    readStatuses(source, '/api/cinematic/videos'),
  ]);
  const found = new Set<RunningWork>([
    ...[...(jobs ?? []), ...(cinematics ?? [])].flatMap((status) => JOB_WORK[status] ?? []),
    ...(streams ?? []).flatMap((status) => STREAM_WORK[status] ?? []),
  ]);
  const work = WORK_RANK.find((candidate) => found.has(candidate));
  if (work !== undefined) return work;
  return jobs === null || streams === null || cinematics === null ? WORK_UNREADABLE : null;
}

export function readOrchestratorWork(target: OrchestratorTarget | null, onError: (error: string) => void): Promise<WorkReading> {
  if (target === null) return Promise.resolve(null);
  return readRunningWork({ ...target, fetch: (url, init) => fetch(url, init), onError });
}

async function readStatuses(source: RunningWorkSource, route: string): Promise<string[] | null> {
  try {
    const response = await source.fetch(`${source.orchestratorUrl}${route}`, {
      headers: { 'X-ClipHub-Token': source.token },
      signal: AbortSignal.timeout(source.timeoutMs ?? 3000),
    });
    if (!response.ok) throw new Error(`${route} answered an error`);
    const jobs = fieldOf(await response.json(), 'jobs');
    if (!Array.isArray(jobs)) return [];
    return jobs.flatMap((job: unknown) => {
      const status = fieldOf(job, 'status');
      return typeof status === 'string' ? [status] : [];
    });
  } catch (err) {
    source.onError?.(`${route}: ${String(err)}`);
    return null;
  }
}

function fieldOf(value: unknown, key: string): unknown {
  if (typeof value !== 'object' || value === null) return undefined;
  return Reflect.get(value, key);
}

export function runningWorkName(work: RunningWork): string {
  return WORK_NAMES[work];
}

export function closePrompt(work: RunningWork): {
  type: 'warning';
  title: string;
  message: string;
  buttons: string[];
  defaultId: number;
  cancelId: number;
  noLink: boolean;
} {
  return {
    type: 'warning',
    title: PRODUCT_NAME,
    message: `Hay ${WORK_NAMES[work]} en marcha. Si cierras, se cancela.`,
    buttons: ['Cancelar', 'Cerrar igualmente'],
    defaultId: 0,
    cancelId: 0,
    noLink: true,
  };
}
