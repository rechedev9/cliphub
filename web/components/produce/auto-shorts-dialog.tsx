'use client';

import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { Layers, RefreshCw } from 'lucide-react';
import {
  AUTO_SHORTS_DEFAULT_LIMIT,
  AUTO_SHORTS_DEFAULT_MIN_SCORE,
  AUTO_SHORTS_LEVELS,
  AUTO_SHORTS_LIMITS,
  AUTO_SHORTS_MAX_LIMIT,
  fetchShortsBatch,
  type AutoShortsBatch,
} from '@/lib/api/auto-shorts';
import type { Play } from '@/lib/api/types';
import { Button } from '@/components/ds/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ds/dialog';
import { Select } from '@/components/ds/select';
import { Surface } from '@/components/ds/surface';

export type AutoShortsDialogProps = {
  matchId: string;
  plays: readonly Play[];
  selected: readonly Play[];
  filtered: readonly Play[] | null;
  disabled: boolean;
  onApply: (playIds: string[]) => void;
};

type Scope = 'selected' | 'filtered' | 'all';
type BatchView = { status: 'loading' } | { status: 'failed' } | { status: 'ready'; batch: AutoShortsBatch; key: string };

export function AutoShortsDialog({ matchId, plays, selected, filtered, disabled, onApply }: AutoShortsDialogProps): ReactNode {
  const [open, setOpen] = useState(false);
  const [scope, setScope] = useState<Scope>('all');
  const [minScore, setMinScore] = useState(AUTO_SHORTS_DEFAULT_MIN_SCORE);
  const [limit, setLimit] = useState(AUTO_SHORTS_DEFAULT_LIMIT);
  const [attempt, setAttempt] = useState(0);
  const [view, setView] = useState<BatchView>({ status: 'loading' });
  const manual = scope === 'selected';
  const pool = scope === 'filtered' ? filtered ?? [] : plays;
  const candidateIds = useMemo(() => scope === 'filtered' ? filtered?.map((play) => play.id) : undefined, [filtered, scope]);
  const key = JSON.stringify([matchId, minScore, limit, candidateIds, attempt]);
  const hidden = filtered ? selected.filter((play) => !filtered.some((item) => item.id === play.id)).length : 0;
  const empty = pool.length === 0;

  useEffect(() => {
    if (!open || manual || empty) return;
    const controller = new AbortController();
    setView({ status: 'loading' });
    fetchShortsBatch(matchId, { minScore, limit, candidateIds, signal: controller.signal })
      .then((batch) => {
        if (!controller.signal.aborted) setView({ status: 'ready', batch, key });
      })
      .catch(() => {
        if (!controller.signal.aborted) setView({ status: 'failed' });
      });
    return () => controller.abort();
  }, [open, matchId, minScore, limit, key, candidateIds, manual, empty]);

  const byId = new Map((manual ? selected : pool).map((play) => [play.id, play]));
  const ranked = view.status === 'ready' && view.key === key ? view.batch.segmentIds.filter((id) => byId.has(id)) : [];
  const chosen = manual ? [...byId.keys()] : ranked;
  const tooMany = chosen.length > AUTO_SHORTS_MAX_LIMIT;
  const level = AUTO_SHORTS_LEVELS.find((option) => option.minScore === minScore);

  return (
    <Dialog open={open} onOpenChange={(next) => {
      if (next) {
        const unfiltered = selected.length ? 'selected' : 'all';
        setScope(filtered ? 'filtered' : unfiltered);
        setView({ status: 'loading' });
      }
      setOpen(next);
    }}>
      <DialogTrigger asChild>
        <Button
          type="button"
          size="sm"
          variant="secondary"
          disabled={disabled || plays.length === 0}
          title="Elige qué jugadas forman el lote antes de grabar."
        >
          <Layers aria-hidden />
          Auto-Shorts
        </Button>
      </DialogTrigger>
      <DialogContent className="max-h-[85dvh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Auto-Shorts · Un vídeo por jugada</DialogTitle>
          <DialogDescription>
            Al aplicar, estas jugadas sustituirán tu selección. Podrás revisarlas antes de grabar en CS2.
          </DialogDescription>
        </DialogHeader>
        <label className="flex flex-col gap-1.5 text-xs text-(--sp-ink-2)">
          Jugadas para el lote
          <Select value={scope} onChange={(event) => {
            const value = event.target.value;
            if (value === 'selected' || value === 'filtered' || value === 'all') setScope(value);
          }}>
            <option value="selected" disabled={!selected.length}>Mi selección ({selected.length}){hidden ? ` · ${hidden} fuera del filtro` : ''}</option>
            {filtered ? <option value="filtered">Las mejores del filtro ({filtered.length})</option> : null}
            <option value="all">Las mejores de toda la partida ({plays.length})</option>
          </Select>
        </label>
        {manual ? (
          <p className="text-xs text-(--sp-ink-2)">Se incluyen todas las jugadas seleccionadas, sin aplicar puntuación mínima.</p>
        ) : <div className="grid gap-3 sm:grid-cols-2">
          <label className="flex min-w-0 flex-col gap-1.5 text-xs text-(--sp-ink-2)">
            Nivel mínimo
            <Select
              value={String(minScore)}
              onChange={(event) => setMinScore(Number(event.target.value))}
            >
              {AUTO_SHORTS_LEVELS.map((option) => (
                <option key={option.minScore} value={String(option.minScore)}>
                  {option.label}
                </option>
              ))}
            </Select>
          </label>
          <label className="flex min-w-0 flex-col gap-1.5 text-xs text-(--sp-ink-2)">
            Máximo de Shorts
            <Select
              value={String(limit)}
              onChange={(event) => setLimit(Number(event.target.value))}
            >
              {AUTO_SHORTS_LIMITS.map((option) => (
                <option key={option} value={String(option)}>
                  {option}
                </option>
              ))}
            </Select>
          </label>
        </div>}
        {!manual && level ? <p className="text-xs text-(--sp-ink-2)">Solo la mejor de cada ronda. {level.hint}</p> : null}
        <Surface
          level="z2"
          radius="card"
          aria-label="Jugadas elegidas"
          aria-live="polite"
          className="flex min-h-24 flex-col gap-2 p-3"
        >
          {!manual && empty ? <p className="text-xs text-(--sp-ink-2)">No hay jugadas con esos filtros. Cambia el filtro o elige toda la partida.</p> : null}
          {!manual && !empty && view.status === 'loading' ? <p className="text-xs text-(--sp-ink-2)">Buscando jugadas…</p> : null}
          {!manual && !empty && view.status === 'failed' ? (
            <div role="alert" className="flex flex-wrap items-center gap-2 text-xs text-(--sp-ink-2)">
              <span>No se pudieron buscar las jugadas.</span>
              <Button type="button" size="sm" variant="secondary" onClick={() => setAttempt((n) => n + 1)}>
                <RefreshCw aria-hidden />
                Reintentar
              </Button>
            </div>
          ) : null}
          {!manual && !empty && view.status === 'ready' && view.key === key && chosen.length === 0 ? (
            <p className="text-xs text-(--sp-ink-2)">Ninguna jugada llega a este nivel. Prueba con un nivel más bajo.</p>
          ) : null}
          {tooMany ? <p role="alert" className="text-xs text-(--sp-warning)">El lote admite hasta {AUTO_SHORTS_MAX_LIMIT} jugadas. Reduce la selección o elige las mejores.</p> : null}
          {chosen.length > 0 && !tooMany ? (
            <ol className="flex flex-col gap-1.5">
              {chosen.map((id, index) => {
                const play = byId.get(id);
                return (
                  <li key={id} className="flex min-w-0 gap-2 text-xs text-(--sp-ink-1)">
                    <span className="font-mono tabular-nums text-(--sp-ink-3)">{index + 1}.</span>
                    <span className="min-w-0 wrap-anywhere">{play?.label}</span>
                  </li>
                );
              })}
            </ol>
          ) : null}
        </Surface>
        <DialogFooter>
          <Button type="button" variant="secondary" onClick={() => setOpen(false)}>
            Cancelar
          </Button>
          <Button
            type="button"
            variant="primary"
            disabled={disabled || chosen.length === 0 || tooMany}
            onClick={() => {
              onApply(chosen);
              setOpen(false);
            }}
          >
            {chosen.length > 0 && !tooMany ? `Aplicar al lote (${chosen.length})` : 'Aplicar al lote'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
