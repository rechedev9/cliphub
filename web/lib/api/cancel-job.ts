import { dataPlane } from './dataplane.ts';
import { apiFetch } from './edition-fetch.ts';

export async function cancelJob(jobId: string): Promise<void> {
  const res = await apiFetch(dataPlane().jobCancelUrl(jobId), { method: 'POST' });
  if (res.ok) return;
  const body: unknown = await res.json().catch(() => null);
  const error = typeof body === 'object' && body !== null ? Reflect.get(body, 'error') : undefined;
  throw new Error(typeof error === 'string' && error ? error : `Studio respondió ${res.status}`);
}
