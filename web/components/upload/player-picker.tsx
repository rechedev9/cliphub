'use client';

import { useState, type ReactNode } from 'react';
import { ArrowRight, Star } from 'lucide-react';
import { toast } from 'sonner';
import type { LibraryMatch } from '@/lib/api/library';
import type { RosterMatch } from '@/lib/api/types';
import type { FaceitScoreboard } from '@/lib/api/faceit-scoreboard';
import { MAX_POV_PLAYERS, MIN_POV_PLAYERS, togglePovPick } from '@/lib/produce/multi-pov';
import { pickablePlayers } from '@/lib/produce/picker-roster';
import { pickerTeams } from '@/lib/produce/picker-teams';
import { jugadaReason, rankByJugadas, type PlayerStars } from '@/lib/produce/player-stars';
import { cn } from '@/lib/utils';
import { FaceitRoster } from '@/components/upload/faceit-roster';
import { RosterTeam, TEAM_META, type PickerPlayer, type RosterTone } from '@/components/upload/roster-team';
import { PlayerAvatar } from '@/components/players/player-avatar';
import { Button, DS_FOCUS_RING } from '@/components/ds/button';

export type PlayerPickerProps = {
  players: PickerPlayer[];
  help: string;
  onPick: (steamId: string) => void;
  onOtherMatch: () => void;
  onPickMany?: (steamIds: string[]) => void;
  match?: RosterMatch;
  seriesMapCount?: number;
  faceit?: FaceitScoreboard | null;
  tone?: RosterTone;
  initialPick?: readonly string[] | null;
  library?: LibraryMatch | null;
};

const QUESTION = '¿Quién sale en el vídeo?';
const TEAM_HELP = 'Marca de 2 a 5 del mismo equipo.';
const RECOMMENDED = 'Recomendado';
const CARD_CLASS = cn(
  'cursor-pointer rounded-[var(--sp-radius-card)] border bg-(--sp-surface-card) transition-colors duration-150',
  'hover:border-(--sp-hairline-strong) hover:bg-(--sp-surface-elevated)',
  DS_FOCUS_RING,
);

function cardBorder(marked: boolean): string {
  return marked ? 'border-(--sp-brand-pulse) bg-(--sp-surface-elevated)' : 'border-(--sp-hairline)';
}

function Stars({ count }: { count: PlayerStars }): ReactNode {
  return (
    <span role="img" aria-label={`${count} de 3 estrellas`} className="inline-flex shrink-0 gap-0.5">
      {[1, 2, 3].map((star) => (
        <Star
          key={star}
          aria-hidden
          className={cn('size-3.5', star <= count ? 'fill-(--sp-warning) text-(--sp-warning)' : 'text-(--sp-ink-3)')}
        />
      ))}
    </span>
  );
}

export function PlayerPicker({
  players: allPlayers,
  help,
  onPick,
  onOtherMatch,
  onPickMany,
  match,
  seriesMapCount,
  faceit,
  tone = 'short',
  initialPick = null,
  library = null,
}: PlayerPickerProps): ReactNode {
  const players = pickablePlayers(allPlayers);
  const ranked = rankByJugadas(players);
  const byId = new Map(players.map((p) => [p.steamId, p]));
  const picked = (initialPick ?? []).flatMap((id) => byId.get(id) ?? []);
  const isSeries = (seriesMapCount ?? 0) >= 2;
  const canPickMany = onPickMany !== undefined && !isSeries;
  const [multi, setMulti] = useState(canPickMany && picked.length > 1);
  const [showStats, setShowStats] = useState(false);
  const [team, setTeam] = useState<PickerPlayer[]>(picked.length > 1 ? picked.slice(0, MAX_POV_PLAYERS) : []);

  if (ranked.length === 0) {
    return (
      <div className="flex flex-col items-center gap-4 py-16 text-center">
        <h1 className="text-[20px] font-semibold text-(--sp-ink-1)">No se pueden leer los jugadores de esta demo.</h1>
        <Button type="button" variant="primary" onClick={onOtherMatch}>
          Elegir otra partida
        </Button>
      </div>
    );
  }

  const faceitBoard = !isSeries && faceit ? faceit : null;
  const faceitById = new Map(
    (faceitBoard?.teams.flatMap((t) => t.players) ?? []).flatMap((p) => (p.steamId ? [[p.steamId, p] as const] : [])),
  );
  const nameOf = (p: PickerPlayer): string => faceitById.get(p.steamId)?.nickname ?? p.name;
  const starsOf = new Map(ranked.map(({ player, stars }) => [player.steamId, stars]));
  const [best] = ranked;
  const chosen = new Set(multi ? team.map((p) => p.steamId) : picked.map((p) => p.steamId));
  const groups = pickerTeams({ players, match: isSeries ? null : (match ?? null), library: isSeries ? null : library });

  const toggle = (steamId: string) => {
    const player = byId.get(steamId);
    if (!player) return;
    const [first] = team;
    const adding = !team.some((p) => p.steamId === steamId);
    if (adding && first !== undefined && first.team !== player.team) {
      toast('Solo se combinan jugadores del mismo equipo', {
        description: `Empiezas una selección nueva con ${nameOf(player)}.`,
      });
    } else if (adding && team.length >= MAX_POV_PLAYERS) {
      toast(`Ya tienes ${MAX_POV_PLAYERS} jugadores`, { description: 'Quita uno para añadir otro.' });
    }
    setTeam((current) => togglePovPick(current, player));
  };
  const choose = multi ? toggle : onPick;
  const pickTeam = (steamIds: readonly string[]) =>
    setTeam(steamIds.flatMap((id) => byId.get(id) ?? []).slice(0, MAX_POV_PLAYERS));

  const missingMaps = (p: PickerPlayer): ReactNode =>
    isSeries && p.mapsPresent !== undefined && p.mapsPresent < (seriesMapCount ?? 0) ? (
      <span className="font-mono text-xs text-(--sp-ink-3)">
        {p.mapsPresent}/{seriesMapCount} mapas
      </span>
    ) : null;

  const picture = (p: PickerPlayer, size: number) => {
    const found = faceitById.get(p.steamId);
    return <PlayerAvatar nickname={nameOf(p)} playerID={found?.playerId ?? ''} avatar={found?.avatar} size={size} />;
  };

  return (
    <div className="flex flex-col gap-4">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div className="flex min-w-0 flex-col gap-1">
          <h1 className="text-[20px] font-semibold tracking-[-0.02em] text-(--sp-ink-1)">{QUESTION}</h1>
          <p className="text-[13px] text-(--sp-ink-2)">{multi ? TEAM_HELP : help}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {canPickMany ? (
            <Button type="button" variant="ghost" size="sm" onClick={() => setMulti(!multi)}>
              {multi ? 'Elegir solo uno' : 'Elegir varios del equipo'}
            </Button>
          ) : null}
          <Button type="button" variant="ghost" size="sm" aria-expanded={showStats} onClick={() => setShowStats(!showStats)}>
            {showStats ? 'Ocultar estadísticas' : 'Ver estadísticas'}
          </Button>
          {multi ? (
            <Button
              type="button"
              variant="primary"
              disabled={team.length < MIN_POV_PLAYERS}
              onClick={() => onPickMany?.(team.map((p) => p.steamId))}
            >
              {team.length >= MIN_POV_PLAYERS ? `Analizar ${team.length} jugadores` : 'Analizar jugadores'}
              <ArrowRight aria-hidden />
            </Button>
          ) : null}
        </div>
      </header>

      {multi ? null : (
        <button
          type="button"
          onClick={() => onPick(best.player.steamId)}
          className={cn(CARD_CLASS, cardBorder(chosen.has(best.player.steamId)), 'flex items-center gap-4 p-4 text-left')}
        >
          {picture(best.player, 72)}
          <span className="flex min-w-0 flex-1 flex-col gap-1">
            <span className="text-[20px] font-semibold text-(--sp-ink-1) [overflow-wrap:anywhere]">{nameOf(best.player)}</span>
            <Stars count={best.stars} />
            <span className="text-[13px] text-(--sp-ink-2)">{jugadaReason(best.player, isSeries)}</span>
            {missingMaps(best.player)}
          </span>
          <span className="inline-flex shrink-0 items-center gap-2 rounded-[var(--sp-radius-control)] bg-(--sp-cta-bg) px-4 py-2 text-[13px] font-semibold text-(--sp-cta-fg)">
            Elegir
            <ArrowRight aria-hidden className="size-4" />
          </span>
        </button>
      )}

      {showStats ? (
        <div className="flex flex-col gap-4">
          {faceitBoard ? (
            <FaceitRoster
              board={faceitBoard}
              selected={chosen}
              onSelect={choose}
              onSelectTeam={multi ? pickTeam : undefined}
              selectable={new Set(byId.keys())}
              recommended={best.player.steamId}
              recommendedLabel={RECOMMENDED}
            />
          ) : (
            <div className="grid items-start gap-4 xl:grid-cols-2">
              {groups.map(({ key, side, name, startedAs, score, roster }) => (
                <RosterTeam
                  key={key}
                  side={side}
                  name={name}
                  note={startedAs}
                  roster={roster}
                  score={side === '' ? null : score}
                  tone={tone}
                  chosen={chosen}
                  recommendedId={best.player.steamId}
                  recommendedLabel={RECOMMENDED}
                  seriesMapCount={isSeries ? (seriesMapCount ?? 0) : null}
                  multi={multi}
                  showMvp={players.some((p) => p.mvps > 0)}
                  onChoose={choose}
                  onPickTeam={multi && side !== '' ? () => pickTeam(roster.map((p) => p.steamId)) : undefined}
                />
              ))}
            </div>
          )}
        </div>
      ) : (
        groups.map(({ key, side, name, roster }) => (
          <section key={key} aria-label={name ?? TEAM_META[side].label} className="flex flex-col gap-2">
            <div className="flex items-center justify-between gap-2">
              <h2 className="min-w-0 truncate text-[13px] font-semibold text-(--sp-ink-2)">{name ?? TEAM_META[side].label}</h2>
              {multi && side !== '' ? (
                <Button type="button" variant="secondary" size="sm" onClick={() => pickTeam(roster.map((p) => p.steamId))}>
                  Todo el equipo
                </Button>
              ) : null}
            </div>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 md:grid-cols-5">
              {roster
                .filter((p) => multi || p.steamId !== best.player.steamId)
                .map((p) => (
                  <button
                    key={p.steamId}
                    type="button"
                    aria-pressed={multi ? chosen.has(p.steamId) : undefined}
                    onClick={() => choose(p.steamId)}
                    className={cn(CARD_CLASS, cardBorder(chosen.has(p.steamId)), 'flex min-w-0 flex-col items-center gap-1.5 px-2 py-3 text-center')}
                  >
                    {picture(p, 40)}
                    <span className="max-w-full text-[13px] font-semibold text-(--sp-ink-1) [overflow-wrap:anywhere]">{nameOf(p)}</span>
                    <Stars count={starsOf.get(p.steamId) ?? 1} />
                    {missingMaps(p)}
                  </button>
                ))}
            </div>
          </section>
        ))
      )}
    </div>
  );
}
