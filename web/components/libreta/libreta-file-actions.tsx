'use client';

import { useRef, useState, type ChangeEvent, type ReactNode } from 'react';
import { FileDown, FileUp } from 'lucide-react';
import { exportLibreta } from '@/lib/api/library';
import { importLibretaText } from '@/lib/libreta/libreta-file';
import { stratbookFileName } from '@/lib/stratbook/plays';
import { loadErrorMessage } from '@/lib/load-error';
import { Button } from '@/components/ui/button';
import { downloadJson } from './play-list';

export function LibretaFileActions({ onImported, canExport = true }: { onImported: () => void; canExport?: boolean }): ReactNode {
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  async function exportAll(): Promise<void> {
    setBusy(true);
    setMessage(null);
    try {
      const name = stratbookFileName(new Date());
      downloadJson(await exportLibreta(), name);
      setMessage(`Libreta exportada en ${name}.`);
    } catch (error) {
      setMessage(loadErrorMessage({ error, lead: 'No se pudo exportar la Libreta.' }));
    } finally {
      setBusy(false);
    }
  }

  async function importFile(event: ChangeEvent<HTMLInputElement>): Promise<void> {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (file === undefined) return;
    setBusy(true);
    setMessage(null);
    setMessage(await importLibretaText(await file.text()));
    setBusy(false);
    onImported();
  }

  return (
    <div className="flex flex-col items-start gap-2 lg:items-end">
      <div className="flex flex-wrap items-center gap-2">
        <Button type="button" variant="outline" size="sm" disabled={busy} onClick={() => fileRef.current?.click()}>
          <FileUp aria-hidden />
          Importar libreta
        </Button>
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={busy || !canExport}
          title={canExport ? undefined : 'Añade al menos una jugada, lineup o llamada para exportar'}
          onClick={() => void exportAll()}
        >
          <FileDown aria-hidden />
          Exportar libreta
        </Button>
        <input
          ref={fileRef}
          type="file"
          accept=".json,application/json"
          aria-label="Fichero de la Libreta entera"
          className="sr-only"
          tabIndex={-1}
          onChange={(event) => void importFile(event)}
        />
      </div>
      {message ? (
        <p role="status" className="max-w-80 text-body-sm text-fg-2 lg:text-right">
          {message}
        </p>
      ) : null}
    </div>
  );
}
