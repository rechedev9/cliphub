'use client';

import { useRecentDrafts } from '@/lib/studio-query/use-drafts';
import { draftCards } from '@/lib/studio-query/draft-cards';
import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactElement } from 'react';
import { useRouter } from 'next/navigation';
import { useQueryClient } from '@tanstack/react-query';
import { Search } from 'lucide-react';
import { api } from '@/lib/api';
import { listFollowedFaceitPlayers, type FaceitFollowedList } from '@/lib/api/faceit';
import { streamsApi, type StreamJob } from '@/lib/api/streams';
import type { Match, Video } from '@/lib/api/types';
import { studioQueryKeys } from '@/lib/studio-query/query-keys';
import {
  DESKTOP_PALETTE_GROUP_LABEL,
  desktopPaletteEntityRows,
  desktopPaletteLocalRows,
  type DesktopPaletteRow,
  type DesktopPaletteSources,
} from '@/lib/search/desktop-palette';
import { cn } from '@/lib/utils';
import { DS_FOCUS_RING } from '@/components/ds/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ds/dialog';

const EMPTY_SOURCES: DesktopPaletteSources = {
  videos: [],
  matches: [],
  streams: [],
  faceitPlayers: [],
};

export function DesktopCommandPalette(): ReactElement {
  const [open, setOpen] = useState(false);

  useEffect(() => {
    const onKey = (event: globalThis.KeyboardEvent): void => {
      if ((event.ctrlKey || event.metaKey) && !event.altKey && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        setOpen(true);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  return (
    <>
      <button
        type="button"
        data-slot="desktop-command-trigger"
        aria-label="Buscar en Studio"
        title="Buscar acciones, vídeos o demos · Ctrl K"
        onClick={() => setOpen(true)}
        className={cn(
          'inline-flex h-7 items-center gap-2 rounded-[var(--sp-radius-control)] border border-(--sp-hairline) bg-(--sp-surface-card) px-2.5 text-xs text-(--sp-ink-2)',
          'transition-colors duration-150 hover:border-(--sp-hairline-strong) hover:bg-(--sp-surface-elevated) hover:text-(--sp-ink-1)',
          DS_FOCUS_RING,
        )}
      >
        <Search aria-hidden className="size-3.5 text-(--sp-ink-3)" />
        <span className="max-sm:sr-only">Buscar</span>
        <kbd className="rounded border border-(--sp-hairline) bg-(--sp-surface-shell) px-1.5 py-0.5 font-mono text-[11px] leading-none text-(--sp-ink-3) max-md:hidden">
          Ctrl K
        </kbd>
      </button>
      {open ? <PaletteDialog onClose={() => setOpen(false)} /> : null}
    </>
  );
}

function PaletteDialog({ onClose }: { onClose: () => void }): ReactElement {
  const router = useRouter();
  const queryClient = useQueryClient();
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  const [sources, setSources] = useState<DesktopPaletteSources>(() => ({
    videos: queryClient.getQueryData<Video[]>(studioQueryKeys.videos.list()) ?? EMPTY_SOURCES.videos,
    matches: queryClient.getQueryData<Match[]>(studioQueryKeys.demos.list) ?? EMPTY_SOURCES.matches,
    streams: queryClient.getQueryData<StreamJob[]>(studioQueryKeys.streams.list) ?? EMPTY_SOURCES.streams,
    faceitPlayers:
      queryClient.getQueryData<FaceitFollowedList>(studioQueryKeys.faceit.followed)?.players ??
      EMPTY_SOURCES.faceitPlayers,
  }));
  const [loading, setLoading] = useState(() => {
    return (
      queryClient.getQueryData(studioQueryKeys.videos.list()) === undefined &&
      queryClient.getQueryData(studioQueryKeys.demos.list) === undefined &&
      queryClient.getQueryData(studioQueryKeys.streams.list) === undefined &&
      queryClient.getQueryData(studioQueryKeys.faceit.followed) === undefined
    );
  });
  const listRef = useRef<HTMLUListElement>(null);

  useEffect(() => {
    let cancelled = false;
    void Promise.allSettled([
      queryClient.ensureQueryData({
        queryKey: studioQueryKeys.videos.list(),
        queryFn: () => api.listVideos(),
        staleTime: 15_000,
      }),
      queryClient.ensureQueryData({
        queryKey: studioQueryKeys.demos.list,
        queryFn: () => api.listMatches(),
        staleTime: 15_000,
      }),
      queryClient.ensureQueryData({
        queryKey: studioQueryKeys.streams.list,
        queryFn: () => streamsApi.listJobs(),
        staleTime: 15_000,
      }),
      queryClient.ensureQueryData({
        queryKey: studioQueryKeys.faceit.followed,
        queryFn: () => listFollowedFaceitPlayers(),
        staleTime: 30_000,
      }),
    ]).then(([videos, matches, streams, faceit]) => {
      if (cancelled) return;
      setSources({
        videos: videos.status === 'fulfilled' ? videos.value : [],
        matches: matches.status === 'fulfilled' ? matches.value : [],
        streams: streams.status === 'fulfilled' ? streams.value : [],
        faceitPlayers: faceit.status === 'fulfilled' ? faceit.value.players : [],
      });
      setLoading(false);
    });
    return () => {
      cancelled = true;
    };
  }, [queryClient]);

  const drafts = useRecentDrafts('all').data;
  const rows = useMemo<DesktopPaletteRow[]>(() => {
    const local = desktopPaletteLocalRows(query);
    const entities = desktopPaletteEntityRows(query, { ...sources, drafts: draftCards({ drafts: drafts ?? [], matches: sources.matches, streams: sources.streams }) });
    return [...local, ...entities];
  }, [query, sources, drafts]);

  const current = Math.min(active, Math.max(rows.length - 1, 0));

  const go = (row: DesktopPaletteRow | undefined): void => {
    if (row === undefined) return;
    onClose();
    router.push(row.href);
  };

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>): void => {
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      if (rows.length === 0) return;
      const next = (current + (event.key === 'ArrowDown' ? 1 : rows.length - 1)) % rows.length;
      setActive(next);
      listRef.current?.querySelector(`[data-index="${next}"]`)?.scrollIntoView({ block: 'nearest' });
    } else if (event.key === 'Enter') {
      event.preventDefault();
      go(rows[current]);
    }
  };

  return (
    <Dialog open onOpenChange={(next) => (next ? null : onClose())}>
      <DialogContent className="top-[14%] translate-y-0 gap-0 overflow-hidden p-0 sm:max-w-xl" showCloseButton={false}>
        <DialogHeader className="sr-only">
          <DialogTitle>Paleta de comandos de Studio</DialogTitle>
          <DialogDescription>
            Acciones rápidas, secciones, vídeos, demos, streams y jugadores FACEIT.
          </DialogDescription>
        </DialogHeader>

        <div className="flex items-center gap-2.5 border-b border-(--sp-hairline) px-3.5 py-2.5">
          <Search aria-hidden className="size-4 shrink-0 text-(--sp-ink-3)" />
          <input
            autoFocus
            value={query}
            onChange={(event) => {
              setQuery(event.target.value);
              setActive(0);
            }}
            onKeyDown={onKeyDown}
            placeholder="Buscar acciones, borradores, demos, análisis…"
            aria-label="Buscar en Studio"
            className="h-7 w-full min-w-0 bg-transparent text-[13px] text-(--sp-ink-1) placeholder:text-(--sp-ink-3) focus:outline-none"
          />
          <kbd className="rounded border border-(--sp-hairline) bg-(--sp-surface-card) px-1.5 py-0.5 font-mono text-[11px] text-(--sp-ink-3)">
            Esc
          </kbd>
        </div>

        {rows.length === 0 ? (
          <p className="px-4 py-6 text-center text-xs text-(--sp-ink-3)">
            {loading ? 'Cargando biblioteca local…' : 'Ninguna acción, vídeo o demo coincide con esa búsqueda.'}
          </p>
        ) : (
          <ul
            ref={listRef}
            role="listbox"
            aria-label="Resultados"
            className="flex max-h-[58vh] flex-col overflow-y-auto p-1.5"
          >
            {rows.map((row, index) => {
              const showGroup = index === 0 || rows[index - 1]?.group !== row.group;
              return (
                <li key={row.key} role="presentation">
                  {showGroup ? (
                    <p className="px-2.5 pt-2.5 pb-1 text-xs font-medium text-(--sp-ink-3)">
                      {DESKTOP_PALETTE_GROUP_LABEL[row.group]}
                    </p>
                  ) : null}
                  <button
                    type="button"
                    role="option"
                    aria-selected={index === current}
                    data-index={index}
                    onMouseEnter={() => setActive(index)}
                    onClick={() => go(row)}
                    className={cn(
                      'flex w-full items-center justify-between gap-3 rounded-[var(--sp-radius-control)] px-2.5 py-2 text-left transition-colors duration-100',
                      index === current
                        ? 'bg-white/10 text-(--sp-ink-1)'
                        : 'text-(--sp-ink-2) hover:bg-white/5',
                    )}
                  >
                    <span className="truncate text-[13px] font-medium">{row.title}</span>
                    {row.subtitle ? (
                      <span className="shrink-0 truncate text-xs text-(--sp-ink-3)">{row.subtitle}</span>
                    ) : null}
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </DialogContent>
    </Dialog>
  );
}
