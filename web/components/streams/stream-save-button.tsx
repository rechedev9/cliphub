'use client';

import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { Download, FolderOpen } from 'lucide-react';
import { streamsApi, type StreamVariant } from '@/lib/api/streams';
import { streamVideoFilename } from '@/lib/streams/download';
import { useStudioActivity } from '@/components/providers/studio-activity-provider';
import { Button } from '@/components/ds/button';

type DownloadsBridge = { isSaved: (url: string) => Promise<boolean>; reveal: (url: string) => Promise<boolean> };

function bridge(): DownloadsBridge | undefined {
  return (window as unknown as { cliphubDownloads?: DownloadsBridge }).cliphubDownloads;
}

export function StreamSaveButton({
  jobId,
  variant,
  clipId,
  title,
  revision,
  prominent = false,
  disabled = false,
}: {
  jobId: string;
  variant: StreamVariant;
  clipId: string;
  title: string;
  revision?: string;
  prominent?: boolean;
  disabled?: boolean;
}): ReactNode {
  const url = streamsApi.videoUrl(jobId, variant, clipId, revision);
  const { windowActive } = useStudioActivity();
  const [saved, setSaved] = useState(false);

  const checkSaved = useCallback(() => {
    const api = bridge();
    if (!api || disabled) return;
    void api
      .isSaved(new URL(url, window.location.origin).href)
      .then((value) => setSaved(value))
      .catch(() => {});
  }, [url, disabled]);

  useEffect(() => {
    setSaved(false);
    if (windowActive) checkSaved();
  }, [checkSaved, windowActive]);

  return (
    <div className="flex flex-wrap gap-2">
      {disabled ? (
        <Button variant="primary" disabled>
          Descargar MP4
        </Button>
      ) : (
        <Button asChild variant={prominent ? 'primary' : 'secondary'}>
          <a
            href={url}
            download={streamVideoFilename(title)}
            aria-label={`Descargar MP4: ${title}`}
            onClick={() => {
              window.setTimeout(checkSaved, 800);
            }}
          >
            <Download aria-hidden />
            Descargar MP4
          </a>
        </Button>
      )}
      {saved && !disabled ? (
        <Button
          variant="secondary"
          onClick={() => {
            void bridge()?.reveal(new URL(url, window.location.origin).href);
          }}
        >
          <FolderOpen aria-hidden />
          Abrir carpeta
        </Button>
      ) : null}
    </div>
  );
}
