'use client';

import { useState, type ReactNode } from 'react';
import { ArrowRight } from 'lucide-react';
import { toast } from 'sonner';
import type { LibraryMatch } from '@/lib/api/library';
import type { RosterMatch } from '@/lib/api/types';
import type { FaceitScoreboard } from '@/lib/api/faceit-scoreboard';
import { MAX_POV_PLAYERS, MIN_POV_PLAYERS, togglePovPick } from '@/lib/produce/multi-pov';
import { pickablePlayers } from '@/lib/produce/picker-roster';
import { pickerTeams } from '@/lib/produce/picker-teams';
import { bestByJugadas } from '@/lib/produce/best-player';
import { FaceitRoster } from '@/components/upload/faceit-roster';
import { RosterTeam, type PickerPlayer, type RosterTone } from '@/components/upload/roster-team';
import { Button } from '@/components/ds/button';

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
  const best = bestByJugadas(players);
  const byId = new Map(players.map((p) => [p.steamId, p]));
  const picked = (initialPick ?? []).flatMap((id) => byId.get(id) ?? []);
  const isSeries = (seriesMapCount ?? 0) >= 2;
  const canPickMany = onPickMany !== undefined && !isSeries;
  const [multi, setMulti] = useState(canPickMany && picked.length > 1);
  const [team, setTeam] = useState<PickerPlayer[]>(picked.length > 1 ? picked.slice(0, MAX_POV_PLAYERS) : []);

  if (best === undefined) {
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

      {faceitBoard ? (
        <FaceitRoster
          board={faceitBoard}
          selected={chosen}
          onSelect={choose}
          onSelectTeam={multi ? pickTeam : undefined}
          selectable={new Set(byId.keys())}
          recommended={best.steamId}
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
              recommendedId={best.steamId}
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
  );
}
