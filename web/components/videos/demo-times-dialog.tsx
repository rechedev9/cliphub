'use client';

import type { ReactNode } from 'react';
import { FileJson } from 'lucide-react';
import { toast } from 'sonner';
import { isLote } from '@/lib/api/auto-shorts';
import type { Video } from '@/lib/api/types';
import { DEMO_TIMES_LABEL, demoTimesChoices, downloadDemoTimes } from '@/lib/clips/demo-times';
import { Button } from '@/components/ds/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ds/dialog';
import { useAutoShortsFiles } from '@/components/videos/auto-shorts-list';

export function exportDemoTimes(url: string, fileTitle: string): void {
  void downloadDemoTimes(url, fileTitle).then((problem) => {
    if (problem !== null) toast.error(problem);
  });
}

export function DemoTimesDialog({
  open,
  onOpenChange,
  video,
  title,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  video: Video;
  title: string;
}): ReactNode {
  const view = useAutoShortsFiles(open ? video : null);
  const lote = isLote(video);
  const loading = lote && view.status === 'loading';
  const failed = lote && view.status === 'failed';
  const replaced = lote && view.status === 'ready' && view.replaced;
  const choices = loading || failed ? [] : demoTimesChoices(video, { title, loteFiles: view.status === 'ready' ? view.files : [] });

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[85dvh] overflow-y-auto sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{DEMO_TIMES_LABEL}</DialogTitle>
          <DialogDescription className="break-words">{title} · un archivo por vídeo.</DialogDescription>
        </DialogHeader>
        {loading ? (
          <p role="status" className="text-[13px] text-(--sp-ink-2)">
            Cargando los Shorts…
          </p>
        ) : null}
        {failed ? (
          <p role="alert" className="text-[13px] text-(--sp-ink-2)">
            No se pudo leer la lista de Shorts. Cierra esta ventana y vuelve a abrirla para reintentar.
          </p>
        ) : null}
        {replaced ? (
          <p className="text-[13px] text-(--sp-ink-2)">
            Studio ya no guarda la lista de este lote. Solo se pueden exportar los tiempos del primer Short.
          </p>
        ) : null}
        <ul className="flex flex-col gap-2">
          {choices.map((choice) => (
            <li key={choice.url} className="flex items-center justify-between gap-2 rounded-[var(--sp-radius-control)] border border-(--sp-hairline) px-3 py-2">
              <span className="text-[13px] font-medium text-(--sp-ink-1)">{choice.label}</span>
              <Button
                type="button"
                size="sm"
                variant="secondary"
                aria-label={`Exportar los tiempos de ${choice.label}`}
                onClick={() => exportDemoTimes(choice.url, choice.fileTitle)}
              >
                <FileJson aria-hidden />
                JSON
              </Button>
            </li>
          ))}
        </ul>
      </DialogContent>
    </Dialog>
  );
}
