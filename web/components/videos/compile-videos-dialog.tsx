'use client';

import { useEffect, useState, type ReactNode } from 'react';
import { ArrowDown, ArrowUp, Film } from 'lucide-react';
import { apiFetch } from '@/lib/api/edition-fetch';
import type { Video } from '@/lib/api/types';
import { prettyMapName } from '@/lib/format';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';

export type CompileCandidate = {
  readonly id: string;
  readonly jobId: string;
  readonly variant: string;
  readonly name?: string;
  readonly title: string;
  readonly map: string;
  readonly defaultCardTitle: string;
};

type CompileRow = {
  readonly candidate: CompileCandidate;
  readonly selected: boolean;
  readonly cardTitle: string;
};

type CompileApiResponse = {
  video_id: string;
  download_url: string;
  bytes: number;
  segments: number;
  duration_seconds: number;
};

function videoSegmentName(downloadUrl: string | undefined): string | undefined {
  if (!downloadUrl) return undefined;
  const marker = '/videos/';
  const at = downloadUrl.lastIndexOf(marker);
  if (at === -1) return undefined;
  const tail = downloadUrl.slice(at + marker.length).split('?')[0]?.trim();
  return tail ? decodeURIComponent(tail) : undefined;
}

export function compileCandidatesFromVideos(videos: readonly Video[]): CompileCandidate[] {
  const out: CompileCandidate[] = [];
  for (const video of videos) {
    if (video.status !== 'ready' || !video.jobId || !video.variant) continue;
    const mapName = video.map ? prettyMapName(video.map) : '';
    const defaultCardTitle = mapName ? `${mapName} · ${video.title}` : video.title;
    out.push({
      id: video.id,
      jobId: video.jobId,
      variant: video.variant,
      name: videoSegmentName(video.downloadUrl),
      title: video.title,
      map: video.map,
      defaultCardTitle,
    });
  }
  return out;
}

function downloadBlob(blob: Blob, fileName: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 30_000);
}

export function CompileVideosDialog({
  open,
  onOpenChange,
  candidates,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  candidates: readonly CompileCandidate[];
}): ReactNode {
  const [rows, setRows] = useState<CompileRow[]>(() =>
    candidates.map((candidate) => ({ candidate, selected: false, cardTitle: candidate.defaultCardTitle })),
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [doneMessage, setDoneMessage] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setRows(candidates.map((candidate, index) => ({
      candidate,
      selected: candidates.length <= 6 && index < 6,
      cardTitle: candidate.defaultCardTitle,
    })));
    setError(null);
    setDoneMessage(null);
  }, [open, candidates]);

  const selectedRows = rows.filter((row) => row.selected);

  function toggleRow(id: string): void {
    setRows((current) => current.map((row) => (row.candidate.id === id ? { ...row, selected: !row.selected } : row)));
  }

  function updateCardTitle(id: string, cardTitle: string): void {
    setRows((current) => current.map((row) => (row.candidate.id === id ? { ...row, cardTitle } : row)));
  }

  function moveRow(index: number, delta: -1 | 1): void {
    const nextIndex = index + delta;
    if (nextIndex < 0 || nextIndex >= rows.length) return;
    setRows((current) => {
      const next = [...current];
      const [item] = next.splice(index, 1);
      if (item === undefined) return current;
      next.splice(nextIndex, 0, item);
      return next;
    });
  }

  async function compile(): Promise<void> {
    if (selectedRows.length < 2 || selectedRows.length > 20 || busy) return;
    setBusy(true);
    setError(null);
    setDoneMessage(null);
    try {
      const segments = selectedRows.map((row) => ({
        job_id: row.candidate.jobId,
        variant: row.candidate.variant,
        name: row.candidate.name ?? '',
        title: row.cardTitle.trim(),
      }));
      const res = await apiFetch('/api/videos/compile', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ segments }),
      });
      if (!res.ok) {
        setError('No se pudieron unir los vídeos. Comprueba que siguen listos en disco.');
        return;
      }
      const compiled: CompileApiResponse = await res.json();
      const fileRes = await apiFetch(`/api/videos/compiled/${encodeURIComponent(compiled.video_id)}`);
      if (!fileRes.ok) {
        setError('El vídeo unido se creó, pero no se pudo descargar.');
        return;
      }
      const blob = await fileRes.blob();
      downloadBlob(blob, 'review-compilado.mp4');
      setDoneMessage(`Vídeo unido descargado (${compiled.segments} partes).`);
    } catch {
      setError('No se pudieron unir los vídeos.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={(next) => !busy && onOpenChange(next)}>
      <DialogContent className="max-w-2xl">
        <DialogHeader>
          <DialogTitle>Unir vídeos de varias partidas</DialogTitle>
          <DialogDescription>
            Elige entre 2 y 20 vídeos ya renderizados, ordénalos y añade una tarjeta de título antes de cada mapa o segmento.
          </DialogDescription>
        </DialogHeader>

        <div className="flex max-h-80 flex-col gap-2 overflow-y-auto pr-1">
          {rows.map((row, index) => (
            <div
              key={row.candidate.id}
              className="flex flex-col gap-2 rounded-md border border-border-subtle bg-surface-1 p-2.5"
            >
              <div className="flex items-center gap-2">
                <input
                  type="checkbox"
                  className="accent-[var(--primary)]"
                  checked={row.selected}
                  disabled={busy}
                  aria-label={`Incluir ${row.candidate.title}`}
                  onChange={() => toggleRow(row.candidate.id)}
                />
                <span className="min-w-0 flex-1 truncate text-body-sm font-medium text-fg-1">
                  {row.candidate.title}
                </span>
                {row.candidate.map ? (
                  <span className="text-meta text-fg-3">{prettyMapName(row.candidate.map)}</span>
                ) : null}
                <Button
                  type="button"
                  size="icon-xs"
                  variant="ghost"
                  disabled={busy || index === 0}
                  aria-label={`Subir ${row.candidate.title}`}
                  onClick={() => moveRow(index, -1)}
                >
                  <ArrowUp aria-hidden />
                </Button>
                <Button
                  type="button"
                  size="icon-xs"
                  variant="ghost"
                  disabled={busy || index === rows.length - 1}
                  aria-label={`Bajar ${row.candidate.title}`}
                  onClick={() => moveRow(index, 1)}
                >
                  <ArrowDown aria-hidden />
                </Button>
              </div>
              {row.selected ? (
                <Input
                  value={row.cardTitle}
                  maxLength={160}
                  disabled={busy}
                  placeholder="Tarjeta de título previa (opcional)"
                  onChange={(event) => updateCardTitle(row.candidate.id, event.target.value)}
                  className="h-8 text-body-sm"
                />
              ) : null}
            </div>
          ))}
        </div>

        {error ? (
          <p role="alert" className="text-body-sm text-destructive">
            {error}
          </p>
        ) : null}
        {doneMessage ? (
          <p role="status" className="text-body-sm text-fg-2">
            {doneMessage}
          </p>
        ) : null}

        <DialogFooter>
          <Button type="button" variant="ghost" size="sm" disabled={busy} onClick={() => onOpenChange(false)}>
            Cerrar
          </Button>
          <Button
            type="button"
            size="sm"
            disabled={busy || selectedRows.length < 2 || selectedRows.length > 20}
            loading={busy}
            loadingText="Uniendo vídeos"
            onClick={() => void compile()}
          >
            <Film aria-hidden />
            Unir {selectedRows.length} vídeos en MP4
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
