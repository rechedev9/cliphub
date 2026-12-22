import { apiFetch } from '../api/edition-fetch.ts';

const DEMO_VIDEO_PATH = /^(\/api\/demos\/[^/]+\/renders\/[^/]+\/videos\/[^/?]+)(\?.*)?$/;

export const DEMO_TIMES_LABEL = 'Tiempos de la demo (JSON)';
const UNAVAILABLE_COPY =
  'Este vídeo se creó antes de que ClipHub guardara los ticks de la demo. Vuelve a generarlo para exportarlos.';
const FAILED_COPY = 'No se pudieron exportar los tiempos de la demo.';

export function demoTimesUrl(downloadUrl: string | undefined): string | null {
  const match = DEMO_VIDEO_PATH.exec(downloadUrl ?? '');
  return match ? `${match[1]}/demo-times${match[2] ?? ''}` : null;
}

export async function downloadDemoTimes(url: string, title: string): Promise<string | null> {
  const response = await apiFetch(url, { cache: 'no-store' }).catch(() => null);
  if (response === null) return FAILED_COPY;
  if (response.status === 409) return UNAVAILABLE_COPY;
  if (!response.ok) return FAILED_COPY;
  const href = URL.createObjectURL(await response.blob());
  const anchor = document.createElement('a');
  anchor.href = href;
  anchor.download = `${title.replace(/[\\/:*?"<>|]+/g, ' ').trim() || 'video'} - tiempos demo.json`;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  URL.revokeObjectURL(href);
  return null;
}
