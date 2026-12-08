'use client';

import { useRef, useState, type DragEvent, type ReactNode } from 'react';
import Link from 'next/link';
import { FileUp, Link2 } from 'lucide-react';
import { demoUrlErrorMessage, importDemoByUrl, validateDemoImportUrl } from '@/lib/api/demo-url';
import { importLibraryDemo, isLibraryOffline, LibraryApiError, type LibraryImportResult } from '@/lib/api/library';
import { flowHref, matchHref, PRODUCE_FORMAT, reportHref } from '@/lib/clips/routes';
import { currentEdition } from '@/lib/edition-routes';
import { importErrorLabel } from '@/lib/library/partidas';
import { importSharePackage } from '@/lib/api/share-package';
import { SHARE_FILE, shareErrorLabel, shareImportSummary, type SharePackageImport } from '@/lib/library/share';
import { StatusTag, type StatusTagTone } from '@/components/studio/status-tag';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { cn } from '@/lib/utils';
import { offlineMessage } from '@/lib/load-error';

const DEMO_FILE = /\.dem(\.zst)?$/i;

type PackageResult = { readonly package: SharePackageImport } | { readonly packageError: string };
type FileResult = { readonly name: string; readonly result: LibraryImportResult | PackageResult | 'pending' | 'error' };

/** The page a finished package import opens: the report it brought. */
function importedHref(result: SharePackageImport): string | null {
  return result.report_id ? reportHref(result.report_id) : null;
}

/** The sentence a failed package import shows. */
function packageImportError(failure: unknown): string {
  if (isLibraryOffline(failure)) return offlineMessage();
  const code = failure instanceof LibraryApiError ? failure.code : undefined;
  return shareErrorLabel(code, 'No se pudo importar el paquete.');
}

async function importFile(file: File, tags: readonly string[]): Promise<FileResult['result']> {
  if (!SHARE_FILE.test(file.name)) return importLibraryDemo(file, tags);
  try {
    return { package: await importSharePackage(file) };
  } catch (failure) {
    return { packageError: packageImportError(failure) };
  }
}

const RESULT_TAG: Record<LibraryImportResult['status'], { label: string; tone: StatusTagTone }> = {
  imported: { label: 'Importada', tone: 'success' },
  duplicate: { label: 'Ya estaba', tone: 'neutral' },
  rejected: { label: 'Rechazada', tone: 'danger' },
};

/** Import of several demos into the library, one request per file so each one reports on its own. */
/** `trigger` swaps the default Importar demos button for another opener, such as the sidebar's Demo button. */
export function DemoImport({ onImported, trigger }: { onImported: () => void; trigger?: (openDialog: () => void) => ReactNode }): ReactNode {
  const [open, setOpen] = useState(false);
  const [files, setFiles] = useState<File[]>([]);
  const [tag, setTag] = useState('');
  const [results, setResults] = useState<FileResult[]>([]);
  const [busy, setBusy] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [offline, setOffline] = useState(false);
  const [demoUrl, setDemoUrl] = useState('');
  const [urlBusy, setUrlBusy] = useState(false);
  const [urlError, setUrlError] = useState<string | null>(null);
  const [urlImportedJobId, setUrlImportedJobId] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const desktop = currentEdition() === 'desktop';
  const anyBusy = busy || urlBusy;

  function choose(list: FileList | null): void {
    const picked = Array.from(list ?? []).filter((file) => DEMO_FILE.test(file.name) || SHARE_FILE.test(file.name));
    setFiles(picked);
    setResults([]);
    setOffline(false);
  }

  function drop(event: DragEvent<HTMLDivElement>): void {
    event.preventDefault();
    setDragging(false);
    choose(event.dataTransfer.files);
  }

  async function run(): Promise<void> {
    setBusy(true);
    setOffline(false);
    const tags = tag.trim() === '' ? [] : [tag.trim()];
    const done: FileResult[] = files.map((file) => ({ name: file.name, result: 'pending' }));
    setResults([...done]);
    for (const [index, file] of files.entries()) {
      try {
        done[index] = { name: file.name, result: await importFile(file, tags) };
      } catch (error) {
        done[index] = { name: file.name, result: 'error' };
        if (isLibraryOffline(error)) setOffline(true);
      }
      setResults([...done]);
      onImported();
    }
    setFiles([]);
    setBusy(false);
  }

  function close(next: boolean): void {
    if (anyBusy) return;
    setOpen(next);
    if (!next) {
      setFiles([]);
      setResults([]);
      setTag('');
      setDemoUrl('');
      setUrlError(null);
      setUrlImportedJobId(null);
    }
  }

  async function importFromUrl(): Promise<void> {
    const check = validateDemoImportUrl(demoUrl);
    if (!check.ok) {
      setUrlError(check.message);
      return;
    }
    setUrlBusy(true);
    setUrlError(null);
    setUrlImportedJobId(null);
    try {
      const importedJob = await importDemoByUrl({ url: check.url });
      setUrlImportedJobId(importedJob.id);
      setDemoUrl('');
      onImported();
    } catch (error) {
      setUrlError(demoUrlErrorMessage(error));
    } finally {
      setUrlBusy(false);
    }
  }

  const imported = results.filter((entry) => typeof entry.result === 'object' && 'status' in entry.result && entry.result.status === 'imported').length;

  return (
    <>
      {trigger === undefined ? (
        <Button type="button" size="sm" onClick={() => setOpen(true)}>
          <FileUp aria-hidden />
          Importar demos
        </Button>
      ) : (
        trigger(() => setOpen(true))
      )}
      <Dialog open={open} onOpenChange={close}>
        <DialogContent className="sm:max-w-xl" showCloseButton={!anyBusy}>
          <DialogHeader>
            <DialogTitle>Importar demos</DialogTitle>
            <DialogDescription>
              Demos de CS2 en .dem o .dem.zst, o paquetes .cliphub que te haya pasado un compañero. Una demo que ya está en la biblioteca no se duplica. Cada una se analiza en este PC al llegar.
            </DialogDescription>
          </DialogHeader>

          <div
            onDragOver={(event) => {
              event.preventDefault();
              setDragging(true);
            }}
            onDragLeave={() => setDragging(false)}
            onDrop={drop}
            className={cn(
              'flex flex-col items-center gap-2 rounded-md border border-dashed border-border-strong px-4 py-6 text-center',
              dragging && 'border-primary bg-primary/5',
            )}
          >
            <p className="text-body-sm text-fg-2">Arrastra aquí las demos o los paquetes, o elígelos en el PC.</p>
            <Button type="button" variant="outline" size="sm" disabled={anyBusy} onClick={() => input.current?.click()}>
              Elegir archivos
            </Button>
            <input
              ref={input}
              type="file"
              multiple
              accept=".dem,.zst,.cliphub"
              className="sr-only"
              tabIndex={-1}
              aria-label="Demos o paquetes para importar"
              onChange={(event) => {
                choose(event.target.files);
                event.target.value = '';
              }}
            />
            {files.length > 0 ? (
              <p className="text-body-sm font-medium text-fg-1">
                {files.length === 1 ? '1 archivo elegido' : `${files.length} archivos elegidos`}
              </p>
            ) : null}
          </div>

          <label className="flex flex-col gap-1.5 text-body-sm text-fg-2">
            Etiqueta (opcional)
            <Input value={tag} maxLength={60} disabled={anyBusy} onChange={(event) => setTag(event.target.value)} placeholder="Rival: Vitality" />
          </label>

          {desktop ? (
            <div className="flex flex-col gap-2 rounded-md border border-border-subtle bg-surface-1 p-3">
              <label htmlFor="demo-import-url-input" className="text-body-sm font-medium text-fg-1">
                Importar desde URL
              </label>
              <div className="flex flex-col gap-2 sm:flex-row">
                <Input
                  id="demo-import-url-input"
                  type="url"
                  value={demoUrl}
                  disabled={anyBusy}
                  onChange={(event) => setDemoUrl(event.target.value)}
                  placeholder="https://.../partida.dem.zst"
                  autoComplete="off"
                  spellCheck={false}
                />
                <Button
                  type="button"
                  variant="outline"
                  disabled={anyBusy || demoUrl.trim() === ''}
                  onClick={() => void importFromUrl()}
                >
                  <Link2 aria-hidden className="size-4" />
                  {urlBusy ? 'Descargando…' : 'Importar desde URL'}
                </Button>
              </div>
              {urlError ? (
                <p role="alert" className="text-meta text-destructive">
                  {urlError}
                </p>
              ) : null}
              {urlImportedJobId ? (
                <p role="status" className="text-meta text-fg-2">
                  Demo en cola de análisis.{' '}
                  <Link
                    href={flowHref(PRODUCE_FORMAT.short, { job: urlImportedJobId })}
                    className="text-fg-1 underline decoration-fg-4 underline-offset-4 hover:decoration-fg-1"
                  >
                    Abrir en Shorts
                  </Link>
                </p>
              ) : null}
            </div>
          ) : null}

          {results.length > 0 ? (
            <ul aria-label="Resultado de la importación" className="flex max-h-64 flex-col divide-y divide-border-subtle overflow-y-auto rounded-md border border-border">
              {results.map((entry, index) => (
                <ImportResultRow key={`${entry.name}-${index}`} entry={entry} />
              ))}
            </ul>
          ) : null}
          {offline ? (
            <p role="alert" className="text-body-sm text-destructive">
              {offlineMessage()}
            </p>
          ) : null}

          <DialogFooter>
            <Button type="button" variant="outline" disabled={anyBusy} onClick={() => close(false)}>
              {results.length > 0 && !busy ? 'Cerrar' : 'Cancelar'}
            </Button>
            <Button type="button" disabled={anyBusy || files.length === 0} onClick={() => void run()}>
              {busy ? `Importando ${results.filter((entry) => entry.result !== 'pending').length + 1} de ${results.length}` : 'Importar'}
            </Button>
          </DialogFooter>
          {imported > 0 && !busy ? (
            <p role="status" className="text-body-sm text-fg-2">
              {imported === 1 ? '1 demo nueva en cola de análisis.' : `${imported} demos nuevas en cola de análisis.`}
            </p>
          ) : null}
        </DialogContent>
      </Dialog>
    </>
  );
}

function ImportResultRow({ entry }: { entry: FileResult }): ReactNode {
  let status: ReactNode;
  let detail: ReactNode = null;
  if (entry.result === 'pending') {
    status = <StatusTag tone="neutral">En espera</StatusTag>;
  } else if (entry.result === 'error') {
    status = <StatusTag tone="danger">Error</StatusTag>;
    detail = 'No se pudo enviar el archivo.';
  } else if ('package' in entry.result) {
    status = <StatusTag tone="success">Importado</StatusTag>;
    const href = importedHref(entry.result.package);
    detail = (
      <>
        {shareImportSummary(entry.result.package)}{' '}
        {href ? (
          <Link href={href} className="text-fg-1 underline decoration-fg-4 underline-offset-4 hover:decoration-fg-1">
            Abrir
          </Link>
        ) : null}
      </>
    );
  } else if ('packageError' in entry.result) {
    status = <StatusTag tone="danger">Rechazado</StatusTag>;
    detail = entry.result.packageError;
  } else {
    const tag = RESULT_TAG[entry.result.status];
    status = <StatusTag tone={tag.tone}>{tag.label}</StatusTag>;
    const matchId = entry.result.demo?.match_id;
    if (entry.result.status === 'rejected') detail = importErrorLabel(entry.result.error_code);
    else if (entry.result.status === 'duplicate' && matchId) {
      detail = (
        <Link href={matchHref(matchId)} className="text-fg-1 underline decoration-fg-4 underline-offset-4 hover:decoration-fg-1">
          Abrir la partida
        </Link>
      );
    }
  }
  return (
    <li className="flex flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2 text-body-sm">
      <span className="min-w-0 flex-1 truncate font-mono text-meta text-fg-1">{entry.name}</span>
      {detail ? <span className="text-meta text-fg-2">{detail}</span> : null}
      {status}
    </li>
  );
}
