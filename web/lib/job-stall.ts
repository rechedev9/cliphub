import type { ShellJob, ShellJobStage } from './shell-activity.ts';

const MINUTE_MS = 60_000;

export const STALL_AFTER_MS: Readonly<Record<ShellJobStage, number | null>> = {
  parsing: 2 * 15 * MINUTE_MS,
  recording: 20 * MINUTE_MS,
  composing: 20 * MINUTE_MS,
  acquiring: null,
  queued: null,
};

export type StallNotice = { readonly minutes: number; readonly label: string };

function progressKey(job: ShellJob): string {
  const p = job.progress;
  return p === null ? job.stage : `${job.stage}:${p.done}/${p.total}:${p.percent ?? ''}:${p.stage ?? ''}`;
}

export function progressSince(
  previous: readonly ShellJob[],
  since: ReadonlyMap<string, number>,
  next: readonly ShellJob[],
  now: number,
): Map<string, number> {
  const before = new Map(previous.map((job) => [job.id, progressKey(job)]));
  const out = new Map<string, number>();
  for (const job of next) {
    const kept = since.get(job.id);
    out.set(job.id, kept !== undefined && before.get(job.id) === progressKey(job) ? kept : now);
  }
  return out;
}

export function stallNotice(job: ShellJob, since: number | undefined, now: number): StallNotice | null {
  if (since === undefined || job.kind === 'stream') return null;
  const after = STALL_AFTER_MS[job.stage];
  if (after === null || now - since < after) return null;
  const minutes = Math.floor((now - since) / MINUTE_MS);
  return { minutes, label: `Sin progreso desde hace ${minutes} min` };
}
