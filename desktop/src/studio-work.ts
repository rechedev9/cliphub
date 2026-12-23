import { PRODUCT_NAME } from './product-name.ts';

export type RunningWork = 'capture' | 'render' | 'download' | 'move';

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
  move: 'un traslado de la biblioteca',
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

let libraryMoving = false;

export function markLibraryMove(running: boolean): void {
  libraryMoving = running;
}

export function readOrchestratorWork(target: OrchestratorTarget | null, onError: (error: string) => void): Promise<WorkReading> {
  if (libraryMoving) return Promise.resolve('move');
  if (target === null) return Promise.resolve(null);
  return readRunningWork({ ...target, fetch: (url, init) => fetch(url, init), onError });
}

const QUEUED_WORK: Readonly<Record<string, string>> = {
  capture: 'una grabación',
  render: 'un render',
  import: 'una importación',
  scan: 'una búsqueda de jugadas en un directo',
  voice: 'una extracción de voz de una demo',
  transcription: 'una transcripción',
};

const UNFINISHED_RECORDING = 'Hay una grabación de voz de TeamSpeak sin terminar. Deja de grabar (si TeamSpeak se cerró a medias, vuelve a abrirlo) antes de mover la biblioteca.';

export async function readMoveBlocker(source: RunningWorkSource): Promise<string | null> {
  const unreadable = 'No se ha podido comprobar si hay trabajo en marcha. Reintenta en unos segundos.';
  try {
    const response = await source.fetch(`${source.orchestratorUrl}/api/capabilities`, {
      headers: { 'X-ClipHub-Token': source.token },
      signal: AbortSignal.timeout(source.timeoutMs ?? 3000),
    });
    if (!response.ok) return unreadable;
    const busy = fieldOf(fieldOf(await response.json(), 'workers'), 'busy');
    if (!Array.isArray(busy)) return unreadable;
    if (busy.includes('voice_recording')) return UNFINISHED_RECORDING;
    const name = busy.flatMap((kind: unknown) => (typeof kind === 'string' ? QUEUED_WORK[kind] ?? [] : []))[0];
    if (name !== undefined) return `Hay ${name} en marcha. Espera a que termine para mover la biblioteca.`;
  } catch (err) {
    source.onError?.(`/api/capabilities: ${String(err)}`);
    return unreadable;
  }
  const work = await readRunningWork(source);
  if (work === WORK_UNREADABLE) return unreadable;
  return work === null ? null : `Hay ${WORK_NAMES[work]} en marcha. Espera a que termine para mover la biblioteca.`;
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
