'use client';

import type { ReactNode } from 'react';
import { Trophy, Users } from 'lucide-react';
import { type PlayerTab } from '@/lib/followed-players';
import { SegmentedControl, type SegmentedOption } from '@/components/ds/segmented-control';
import { Surface } from '@/components/ds/surface';

export function PlayerRail({ tab, onTabChange, followedCount, seguidos, ranking }: {
  tab: PlayerTab;
  onTabChange: (tab: PlayerTab) => void;
  followedCount: number;
  seguidos: ReactNode;
  ranking: ReactNode;
}): ReactNode {
  const options: readonly SegmentedOption<PlayerTab>[] = [
    {
      value: 'seguidos',
      label: (
        <span className="inline-flex items-center gap-1.5">
          <Users aria-hidden className="size-3.5" />
          <span>Seguidos</span>
          <span className="font-mono text-xs text-(--sp-ink-3) tabular-nums">{followedCount}</span>
        </span>
      ),
    },
    {
      value: 'ranking',
      label: (
        <span className="inline-flex items-center gap-1.5">
          <Trophy aria-hidden className="size-3.5" />
          <span>Ranking</span>
        </span>
      ),
    },
  ];

  return (
    <Surface
      level="z2"
      radius="card"
      className="min-w-0 self-start overflow-hidden lg:sticky lg:top-14"
      aria-labelledby="player-rail-heading"
    >
      <div className="border-b border-(--sp-hairline) p-3">
        <h2 id="player-rail-heading" className="sr-only">
          Listas de jugadores
        </h2>
        <SegmentedControl
          value={tab}
          onValueChange={onTabChange}
          options={options}
          aria-label="Listas de jugadores"
          className="grid w-full grid-cols-2"
        />
      </div>
      <div className="pt-3">
        {tab === 'seguidos' ? seguidos : ranking}
      </div>
    </Surface>
  );
}
