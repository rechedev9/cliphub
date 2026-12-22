'use client';

import type { ReactNode } from 'react';
import type { DemoPlayer } from '@/lib/api/types';
import { formatDecimal, ratingBarPct } from '@/lib/format';
import { cn } from '@/lib/utils';
import { SelectionMark } from '@/components/clips/selection-mark';
import { Badge } from '@/components/ds/badge';
import { Button, DS_FOCUS_RING } from '@/components/ds/button';
import { Surface } from '@/components/ds/surface';

export type PickerPlayer = DemoPlayer & { mapsPresent?: number };

export type RosterTone = 'short' | 'full' | 'stream' | 'summary';

export const TEAM_META = {
  T: {
    label: 'Terroristas',
    chipClass: 'border-side-t/45 bg-side-t/15 text-side-t',
    avatarClass: 'bg-side-t/20 text-(--sp-ink-1)',
    avatarActive: 'bg-side-t text-(--sp-canvas)',
  },
  CT: {
    label: 'Antiterroristas',
    chipClass: 'border-side-ct/45 bg-side-ct/15 text-side-ct',
    avatarClass: 'bg-side-ct/20 text-(--sp-ink-1)',
    avatarActive: 'bg-side-ct text-(--sp-canvas)',
  },
  '': {
    label: 'Otros',
    chipClass: 'border-(--sp-hairline-strong) bg-(--sp-surface-elevated) text-(--sp-ink-2)',
    avatarClass: 'bg-(--sp-surface-elevated) text-(--sp-ink-1)',
    avatarActive: 'bg-(--sp-cta-bg) text-(--sp-cta-fg)',
  },
} as const;

const STAT_TOOLTIPS = {
  kd: 'Kills y muertes',
  a: 'Asistencias',
  pm: 'Diferencia entre kills y muertes',
  adr: 'Daño medio por ronda',
  kast: '% de rondas con kill/asistencia/sobrevivir/trade',
  hs: '% de kills por headshot',
  rating: 'Rating HLTV 1.0',
  mvp: 'Rondas como MVP',
} as const;

const RATING_BANDS = [
  { min: 1.15, text: 'text-(--sp-success)', bar: 'bg-(--sp-success)' },
  { min: 0.95, text: 'text-(--sp-ink-1)', bar: 'bg-(--sp-ink-2)' },
  { min: 0.8, text: 'text-(--sp-warning)', bar: 'bg-(--sp-warning)' },
  { min: Number.NEGATIVE_INFINITY, text: 'text-(--sp-danger)', bar: 'bg-(--sp-danger)' },
] as const;

function ratingBand(rating: number): (typeof RATING_BANDS)[number] {
  return RATING_BANDS.find((band) => rating >= band.min) ?? RATING_BANDS[RATING_BANDS.length - 1];
}

function signed(n: number): string {
  return n > 0 ? `+${n}` : `${n}`;
}

function initials(name: string): string {
  return Array.from(name.trim()).slice(0, 2).join('').toUpperCase();
}

type HighlightChip = {
  key: string;
  label: string;
  title: string;
  tone: 'brand' | 'neutral';
};

function roundsWith(count: number, what: string): string {
  return `${count} ${count === 1 ? 'ronda' : 'rondas'} con ${what}`;
}

function highlightChips(p: DemoPlayer): HighlightChip[] {
  const chips: HighlightChip[] = [];
  if (p.rounds5k) chips.push({ key: 'ace', label: `ACE ×${p.rounds5k}`, title: roundsWith(p.rounds5k, 'ACE (5 kills)'), tone: 'brand' });
  if (p.rounds4k) chips.push({ key: '4k', label: `4K ×${p.rounds4k}`, title: roundsWith(p.rounds4k, '4 kills'), tone: 'neutral' });
  if (p.rounds3k) chips.push({ key: '3k', label: `3K ×${p.rounds3k}`, title: roundsWith(p.rounds3k, '3 kills'), tone: 'neutral' });
  return chips;
}

export type RosterTeamProps = {
  side: DemoPlayer['team'];
  name?: string | null;
  note?: string | null;
  roster: PickerPlayer[];
  score: number | null;
  tone?: RosterTone;
  chosen: ReadonlySet<string>;
  recommendedId: string | undefined;
  recommendedLabel: string;
  seriesMapCount: number | null;
  multi: boolean;
  showMvp: boolean;
  onChoose: (steamId: string) => void;
  onPickTeam?: () => void;
};

export function RosterTeam(props: RosterTeamProps): ReactNode {
  const { side, roster, score, onPickTeam, name = null, note = null } = props;
  const meta = TEAM_META[side];
  const label = name ?? meta.label;
  const avg = roster.length > 0 ? roster.reduce((s, p) => s + p.rating, 0) / roster.length : 0;

  return (
    <section aria-label={label} className="flex min-w-0 flex-col gap-2">
      <Surface level="z2" radius="card" className="flex flex-wrap items-center gap-x-2.5 gap-y-2 px-3.5 py-2.5">
        {side === '' || note ? null : (
          <span
            className={cn(
              'inline-flex h-5 items-center rounded-[var(--sp-radius-control)] border px-1.5 font-mono text-xs font-semibold',
              meta.chipClass,
            )}
          >
            {side}
          </span>
        )}
        <span className="flex min-w-0 flex-1 items-baseline gap-2">
          <span className="min-w-0 truncate text-[13px] font-semibold text-(--sp-ink-1)">{label}</span>
          {note ? <span className="shrink-0 text-xs text-(--sp-ink-2)">{note}</span> : null}
        </span>
        <span className="font-mono text-xs tabular-nums text-(--sp-ink-3)">media {formatDecimal(avg, 2)}</span>
        {onPickTeam ? (
          <Button type="button" variant="secondary" size="sm" onClick={onPickTeam}>
            Todo el equipo
          </Button>
        ) : null}
        {score === null ? null : (
          <span className="font-mono text-[15px] font-semibold tabular-nums text-(--sp-ink-1)">{score}</span>
        )}
      </Surface>
      <div className="flex flex-col gap-1.5">
        {roster.map((p) => (
          <RosterPlayerButton key={p.steamId} player={p} team={props} />
        ))}
      </div>
    </section>
  );
}

function RosterPlayerButton({ player: p, team }: { player: PickerPlayer; team: RosterTeamProps }): ReactNode {
  const { chosen, recommendedId, recommendedLabel, seriesMapCount, onChoose, multi, showMvp } = team;
  const meta = TEAM_META[team.side];
  const active = chosen.has(p.steamId);
  const chips = highlightChips(p);
  const band = ratingBand(p.rating);
  const plusMinus = p.kills - p.deaths;
  const missingMaps = seriesMapCount !== null && typeof p.mapsPresent === 'number' && p.mapsPresent < seriesMapCount;
  const stats: Array<{ key: keyof typeof STAT_TOOLTIPS; text: string; className?: string }> = [
    { key: 'kd', text: `${p.kills}-${p.deaths}` },
    { key: 'a', text: `${p.assists} A` },
    { key: 'pm', text: signed(plusMinus), className: plusMinus >= 0 ? 'text-(--sp-ink-1)' : undefined },
    { key: 'adr', text: `${Math.round(p.adr)} ADR` },
    { key: 'kast', text: `KAST ${Math.round(p.kast)} %` },
    { key: 'hs', text: `HS ${Math.round(p.hsPct)} %` },
    ...(showMvp ? [{ key: 'mvp' as const, text: `${p.mvps} MVP` }] : []),
  ];

  return (
    <button
      type="button"
      aria-pressed={active}
      onClick={() => onChoose(p.steamId)}
      className={cn(
        'grid w-full cursor-pointer items-center gap-3 rounded-[var(--sp-radius-card)] border px-3 py-2.5 text-left',
        multi ? 'grid-cols-[1.5rem_2.5rem_minmax(0,1fr)_5rem_auto]' : 'grid-cols-[2.5rem_minmax(0,1fr)_5rem_auto]',
        'transition-[background-color,border-color,box-shadow] duration-150 ease-out',
        DS_FOCUS_RING,
        active
          ? 'border-(--sp-brand-pulse)/70 bg-(--sp-surface-elevated) shadow-(--sp-rim-light)'
          : 'border-(--sp-hairline) bg-(--sp-surface-card) hover:border-(--sp-hairline-strong) hover:bg-(--sp-surface-elevated)/65',
      )}
    >
      {multi ? (
        <SelectionMark
          selected={active}
          className={cn(
            'rounded-[var(--sp-radius-control)]',
            active && 'border-(--sp-brand-pulse) bg-(--sp-brand-pulse) text-(--sp-ink-1)',
          )}
        />
      ) : null}
      <span
        data-testid="player-avatar"
        aria-hidden
        className={cn(
          'grid size-10 place-items-center rounded-[var(--sp-radius-control)] text-xs font-semibold',
          active ? meta.avatarActive : meta.avatarClass,
        )}
      >
        {initials(p.name)}
      </span>
      <span className="flex min-w-0 flex-col gap-0.5">
        <span className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
          <span className="min-w-0 truncate text-[13px] font-semibold text-(--sp-ink-1)">{p.name}</span>
          {p.steamId === recommendedId ? (
            <Badge tone="success" size="sm">
              {recommendedLabel}
            </Badge>
          ) : null}
          {missingMaps ? (
            <Badge tone="neutral" mono size="sm">
              {p.mapsPresent}/{seriesMapCount} mapas
            </Badge>
          ) : null}
        </span>
        <span className="text-xs tabular-nums text-(--sp-ink-3)">
          {stats.map((stat, index) => (
            <span key={stat.key}>
              {index > 0 ? ' · ' : null}
              <span title={STAT_TOOLTIPS[stat.key]} className={cn('whitespace-nowrap', stat.className)}>
                {stat.key === 'pm' ? (
                  <>
                    <span aria-hidden>{stat.text}</span>
                    <span className="sr-only">{`${STAT_TOOLTIPS.pm}: ${stat.text}`}</span>
                  </>
                ) : (
                  stat.text
                )}
              </span>
            </span>
          ))}
        </span>
      </span>
      <span className="flex flex-col gap-1" title={STAT_TOOLTIPS.rating}>
        <span className="text-xs text-(--sp-ink-2)">
          Rating <b className={cn('font-mono font-semibold tabular-nums', band.text)}>{formatDecimal(p.rating, 2)}</b>
        </span>
        <span aria-hidden className="h-1 rounded-full bg-(--sp-surface-shell)">
          <span className={cn('block h-full rounded-full', band.bar)} style={{ width: `${ratingBarPct(p.rating)}%` }} />
        </span>
      </span>
      <span className="flex max-w-24 flex-wrap justify-end gap-1">
        {chips.map((c) => (
          <Badge key={c.key} tone={c.tone} mono size="sm" title={c.title}>
            <span aria-hidden>{c.label}</span>
            <span className="sr-only">{c.title}</span>
          </Badge>
        ))}
      </span>
    </button>
  );
}
