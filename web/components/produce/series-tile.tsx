'use client';

import { useState, type ReactNode } from 'react';
import Link from 'next/link';
import { Ellipsis } from 'lucide-react';
import { DropdownMenu } from 'radix-ui';
import { toast } from 'sonner';
import { seriesHref, type ProduceFormat } from '@/lib/clips/routes';
import { deleteErrorMessage } from '@/lib/delete-error';
import { matchDateLabel, prettyMapName } from '@/lib/format';
import type { DemoRowGroup } from '@/lib/produce/demo-rows';
import {
  SERIES_MAP_STATE,
  seriesMapState,
  seriesMapSummary,
  seriesReadySummary,
  type SeriesMapState,
} from '@/lib/produce/series-board';
import { seriesTitle } from '@/lib/series-status';
import { cn } from '@/lib/utils';
import { MapCover } from '@/components/brand/map-cover';
import { Button, DS_FOCUS_RING } from '@/components/ds/button';
import { ConfirmDialog } from '@/components/ds/confirm-dialog';

const STATE_NOTE: Record<SeriesMapState, { label: string; tone: string }> = {
  [SERIES_MAP_STATE.ready]: { label: 'Lista', tone: 'text-(--sp-success)' },
  [SERIES_MAP_STATE.analyzing]: { label: 'Analizando', tone: 'text-(--sp-warning)' },
  [SERIES_MAP_STATE.failed]: { label: 'Falló', tone: 'text-(--sp-danger)' },
  [SERIES_MAP_STATE.unpicked]: { label: 'Sin jugador', tone: 'text-white/80' },
};

export function SeriesTile({
  seriesId,
  rows,
  format,
  onDelete,
}: {
  seriesId: string;
  rows: readonly DemoRowGroup[];
  format: ProduceFormat;
  onDelete: () => Promise<void>;
}): ReactNode {
  const [deleting, setDeleting] = useState(false);
  const maps = rows.map((row) => ({ row, map: row.match.map, state: seriesMapState(row.match.status ?? '') }));
  const counted = seriesMapSummary(maps);
  const title = seriesTitle(counted.total);
  const summary = seriesReadySummary(counted);
  const [first] = rows;

  const confirmDelete = async () => {
    try {
      await onDelete();
    } catch (err) {
      toast.error(deleteErrorMessage(err));
    }
  };

  return (
    <li className="group/tile relative col-span-full h-48 overflow-hidden rounded-[var(--sp-radius-card)] border border-(--sp-hairline-strong) bg-(--sp-surface-card) sm:col-span-2">
      <Link href={seriesHref(seriesId, format)} className={cn('flex size-full flex-col focus-visible:-outline-offset-2', DS_FOCUS_RING)}>
        <span className="flex min-h-0 flex-1">
          {maps.map(({ row, state }) => (
            <span key={row.match.id} className="relative flex min-w-0 flex-1 items-end p-2">
              <span aria-hidden className="absolute inset-0">
                <MapCover map={row.match.map} />
              </span>
              <span aria-hidden className="absolute inset-0 bg-gradient-to-t from-black/90 to-black/20" />
              <span className="relative flex min-w-0 flex-col text-xs font-semibold">
                <span className="truncate text-white">{row.match.map.includes('.') ? row.match.map : prettyMapName(row.match.map)}</span>
                <span className={cn('truncate', STATE_NOTE[state].tone)}>{STATE_NOTE[state].label}</span>
              </span>
            </span>
          ))}
        </span>
        <span className="flex flex-wrap items-baseline justify-between gap-2 px-3 py-2.5">
          <span className="text-[13px] font-semibold text-(--sp-ink-1)">
            {title}
            {first?.match.player ? ` · ${first.match.player}` : ''}
          </span>
          <span className="text-xs text-(--sp-ink-2)">
            {summary}
            {first ? ` · ${matchDateLabel(first.match)}` : ''}
          </span>
        </span>
      </Link>
      <DropdownMenu.Root>
        <DropdownMenu.Trigger asChild>
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            aria-label={`Opciones de ${title}`}
            title={`Opciones de ${title}`}
            className="absolute top-2 right-2 z-10 bg-black/70 text-white opacity-0 group-focus-within/tile:opacity-100 group-hover/tile:opacity-100 data-[state=open]:opacity-100 [@media(hover:none)]:opacity-100"
          >
            <Ellipsis aria-hidden />
          </Button>
        </DropdownMenu.Trigger>
        <DropdownMenu.Portal>
          <DropdownMenu.Content
            align="end"
            sideOffset={4}
            className="z-50 rounded-[var(--sp-radius-card)] border border-(--sp-hairline-strong) bg-(--sp-surface-elevated) p-1 text-[13px] text-(--sp-ink-1) shadow-xl"
          >
            <DropdownMenu.Item
              className="cursor-pointer rounded-[var(--sp-radius-control)] px-3 py-2 outline-none data-highlighted:bg-white/10"
              onSelect={() => setDeleting(true)}
            >
              Borrar serie
            </DropdownMenu.Item>
          </DropdownMenu.Content>
        </DropdownMenu.Portal>
      </DropdownMenu.Root>
      <ConfirmDialog
        open={deleting}
        onOpenChange={setDeleting}
        title="¿Borrar la serie?"
        description={`Se borran las demos de sus ${counted.total} mapas en Crear y sus vídeos. No se puede deshacer.`}
        confirmLabel="Borrar"
        pendingLabel="Borrando…"
        onConfirm={confirmDelete}
      />
    </li>
  );
}
