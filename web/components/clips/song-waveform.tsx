import { useEffect, useState } from 'react';
import { apiFetch } from '@/lib/api/edition-fetch';

const BAR_COUNT = 100;

async function peaks(url: string, signal: AbortSignal) {
  if (new URL(url, location.href).origin !== location.origin) return [];
  const response = await apiFetch(url, { signal, cache: 'force-cache' });
  if (!response.ok || Number(response.headers.get('content-length')) > 8 * 1024 * 1024) return [];
  const bytes = await response.arrayBuffer();
  if (signal.aborted || bytes.byteLength > 8 * 1024 * 1024) return [];
  const context = new OfflineAudioContext(1, 1, 8000);
  const buffer = await context.decodeAudioData(bytes);
  const samples = buffer.getChannelData(0);
  const size = Math.ceil(samples.length / BAR_COUNT);
  return Array.from({ length: BAR_COUNT }, (_, index) => {
    let peak = 0;
    const end = Math.min(samples.length, (index + 1) * size);
    for (let i = index * size; i < end; i += 4) peak = Math.max(peak, Math.abs(samples[i]));
    return Math.max(1, Math.min(32, peak * 32));
  });
}

export function SongWaveform({ url }: { url: string }) {
  const [values, setValues] = useState<number[]>([]);
  useEffect(() => {
    const controller = new AbortController();
    void peaks(url, controller.signal).then((bars) => {
      if (!controller.signal.aborted) setValues(bars);
    }).catch(() => {});
    return () => controller.abort();
  }, [url]);
  if (!values.length) return null;
  const path = values.map((bar, index) => 'M' + (index * 4 + 2) + ' ' + (16 - bar / 2) + 'v' + bar).join(' ');
  return (
    <svg aria-hidden className="h-7 w-full text-fg-2" viewBox="0 0 400 32" preserveAspectRatio="none">
      <path d={path} stroke="currentColor" strokeWidth="2" />
    </svg>
  );
}
