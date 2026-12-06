'use client';

import type { ReactNode } from 'react';
import { RotateCw } from 'lucide-react';
import {
  RANKING_PAGE, RANKING_SIZE, rankingChoiceLabel, rankingErrorMessage, rankingHasMore, rankingNote,
  type RankingChoice, type RankingListState, type RankingOption,
} from '@/lib/faceit-ranking';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ds/button';
import { PlayerRows } from './player-rows';
import { RankingPicker } from './ranking-picker';

const READ_AT = new Intl.DateTimeFormat('es-ES', { dateStyle: 'short', timeStyle: 'short' });

export function RankingPanel({ options, choice, onChoose, list, onMore, onRetry, selectedID, onSelect, followedIDs }: {
  options: readonly RankingOption[];
  choice: RankingChoice | null;
  onChoose: (choice: RankingChoice) => void;
  list: RankingListState;
  onMore: () => void;
  onRetry: () => void;
  selectedID: string | null;
  onSelect: (id: string) => void;
  followedIDs: ReadonlySet<string>;
}): ReactNode {
  const label = choice === null ? '' : rankingChoiceLabel(options, choice);
  let body: ReactNode;
  if (choice === null || list.status === 'loading' || list.status === 'idle') {
    body = (
      <div role="status" aria-label="Cargando ranking" className="space-y-2 border-t border-(--sp-hairline) p-3">
        <div className="h-12 animate-pulse rounded-[var(--sp-radius-control)] bg-(--sp-surface-elevated)" />
        <div className="h-12 animate-pulse rounded-[var(--sp-radius-control)] bg-(--sp-surface-elevated)" />
        <div className="h-12 animate-pulse rounded-[var(--sp-radius-control)] bg-(--sp-surface-elevated)" />
      </div>
    );
  } else if (list.status === 'error') {
    body = (
      <div role="alert" className="space-y-3 border-t border-(--sp-hairline) p-4 text-[13px] text-(--sp-ink-2)">
        <p>{rankingErrorMessage(list.errorCode)}</p>
        <Button variant="secondary" size="sm" onClick={onRetry}>
          <RotateCw aria-hidden />
          Reintentar
        </Button>
      </div>
    );
  } else {
    const shown = Math.min(list.total, RANKING_SIZE);
    body = (
      <PlayerRows
        key={`${choice.kind}:${choice.code}`}
        players={list.players}
        label={label}
        selectedID={selectedID}
        onSelect={onSelect}
        followedIDs={followedIDs}
        empty={`No hay jugadores de ${label} en el ranking de FACEIT.`}
        footer={
          <div className="space-y-3 border-t border-(--sp-hairline) p-3 text-xs">
            {rankingHasMore(list) ? (
              <Button
                variant="secondary"
                size="sm"
                className="w-full"
                onClick={onMore}
                loading={list.loadingMore}
                loadingText="Cargando…"
              >
                Cargar {Math.min(RANKING_PAGE, shown - list.players.length)} más
              </Button>
            ) : null}
            {list.moreErrorCode !== undefined ? (
              <p role="alert" className="text-(--sp-danger)">
                {rankingErrorMessage(list.moreErrorCode)}
              </p>
            ) : null}
            <p className="text-(--sp-ink-3)">
              {shown === 0 ? null : `Puestos 1 a ${list.players.length} de ${shown}. `}
              <span className={cn(list.stale && 'text-(--sp-warning)')}>
                {rankingNote(list, READ_AT.format(list.fetchedAt))}
              </span>
            </p>
          </div>
        }
      />
    );
  }

  return (
    <>
      <div className="px-3 pb-3">
        {choice === null ? (
          <div className="h-8 w-full animate-pulse rounded-[var(--sp-radius-control)] bg-(--sp-surface-elevated)" />
        ) : (
          <RankingPicker options={options} value={choice} onChange={onChoose} />
        )}
      </div>
      {body}
    </>
  );
}
