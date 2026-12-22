'use client';

import { useCallback, useState } from 'react';
import { expandDemoUploads } from '@/lib/upload/expand-archives';

export const DEMO_FILE_ACCEPT = '.dem,.zst,.rar,.zip';

export type DemoIntake = {
  extracting: boolean;
  error: string | null;
  accept: (files: FileList | readonly File[] | null | undefined) => void;
};

export function useDemoIntake({ onFiles, disabled = false }: { onFiles: (files: File[]) => void; disabled?: boolean }): DemoIntake {
  const [extracting, setExtracting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const accept = useCallback(
    (list: FileList | readonly File[] | null | undefined) => {
      const files = list ? Array.from(list) : [];
      if (files.length === 0 || disabled || extracting) return;
      setError(null);
      setExtracting(true);
      void expandDemoUploads(files)
        .then((result) => {
          if (!result.ok) {
            setError(result.error);
            return;
          }
          onFiles(result.files);
        })
        .catch(() => setError('No se pudo leer el archivo. Comprueba que la descarga esté completa y vuelve a elegirlo.'))
        .finally(() => setExtracting(false));
    },
    [disabled, extracting, onFiles],
  );

  return { extracting, error, accept };
}
