import { apiFetch } from '../api/edition-fetch.ts';
import { HOOK_MODE_LABEL, type Video } from '../api/types.ts';

const DEMO_VIDEO_PATH = /^(\/api\/demos\/[^/]+\/renders\/[^/]+\/videos\/[^/?]+)(\?.*)?$/;

export const DEMO_TIMES_LABEL = 'Tiempos de la demo (JSON)';
const UNAVAILABLE_COPY =
  'Este vídeo se creó antes de que ClipHub guardara los ticks de la demo. Vuelve a generarlo para exportarlos.';
const FAILED_COPY = 'No se pudieron exportar los tiempos de la demo.';

export function demoTimesUrl(downloadUrl: string | undefined): string | null {
  const match = DEMO_VIDEO_PATH.exec(downloadUrl ?? '');
  return match ? `${match[1]}/demo-times${match[2] ?? ''}` : null;
}

export type DemoTimesChoice = { label: string; fileTitle: string; url: string };

export function demoTimesChoices(
  video: Pick<Video, 'downloadUrl' | 'hookVariants'> & { editConfig?: { separateShorts?: boolean } },
  { title, loteFiles }: { title: string; loteFiles: readonly { name?: string; url: string }[] },
): DemoTimesChoice[] {
  const lote = video.editConfig?.separateShorts === true;
  const files = loteFiles.length > 0 || video.downloadUrl === undefined ? loteFiles : [{ url: video.downloadUrl }];
  const videos = lote
    ? files.map((file, at) => ({ label: `Short ${at + 1}`, fileTitle: `${title} Short ${at + 1}`, url: file.url }))
    : (video.hookVariants ?? []).map((variant) => {
        const label = HOOK_MODE_LABEL[variant.mode];
        return { label, fileTitle: `${title} (${label})`, url: variant.url };
      });
  return videos.flatMap((choice) => {
    const url = demoTimesUrl(choice.url);
    return url === null ? [] : [{ ...choice, url }];
  });
}

export async function downloadDemoTimes(url: string, title: string): Promise<string | null> {
  const response = await apiFetch(url, { cache: 'no-store' }).catch(() => null);
  if (response === null) return FAILED_COPY;
  if (!response.ok) {
    const body: unknown = await response.json().catch(() => null);
    const unavailable = typeof body === 'object' && body !== null && 'code' in body && body.code === 'demo_times_unavailable';
    return unavailable ? UNAVAILABLE_COPY : FAILED_COPY;
  }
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
