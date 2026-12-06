'use client';

import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { ArrowRight, Users } from 'lucide-react';
import { toast } from 'sonner';
import type { LibraryMatch } from '@/lib/api/library';
import type { DemoPlayer, RosterMatch } from '@/lib/api/types';
import type { FaceitScoreboard } from '@/lib/api/faceit-scoreboard';
import { prettyMapName } from '@/lib/format';
import { MAX_POV_PLAYERS, MIN_POV_PLAYERS, togglePovPick } from '@/lib/produce/multi-pov';
import { pickablePlayers } from '@/lib/produce/picker-roster';
import { pickerScore, pickerTeams, type PickerScoreSide } from '@/lib/produce/picker-teams';
import { cn } from '@/lib/utils';
import { FaceitRoster } from '@/components/upload/faceit-roster';
import { RosterTeam, type PickerPlayer, type RosterTone } from '@/components/upload/roster-team';
import { Badge } from '@/components/ds/badge';
import { Button } from '@/components/ds/button';
import { MetricPill } from '@/components/ds/metric-pill';
import { SegmentedControl } from '@/components/ds/segmented-control';
import { Surface } from '@/components/ds/surface';
import { ProduceBackButton } from '@/components/produce/produce-back-button';

export type PlayerPickerSplitParts = {
  stage: ReactNode;
  inspector: ReactNode;
  inspectorFooter: ReactNode;
};

export type PlayerPickerProps = {
  players: PickerPlayer[];
  onPick: (steamId: string, destination?: 'highlights' | 'full-demo') => void;
  match?: RosterMatch;
  seriesMapCount?: number;
  purpose?: 'highlights' | 'full-demo';
  onCancel?: () => void;
  allowDestinationSwitch?: boolean;
  faceit?: FaceitScoreboard | null;
  onPickMany?: (steamIds: string[]) => void;
  tone?: RosterTone;
  initialPick?: readonly string[] | null;
  library?: LibraryMatch | null;
  renderSplit?: (parts: PlayerPickerSplitParts) => ReactNode;
};

type PickMode = 'one' | 'team';
const PICK_MODES = [
  { value: 'one', label: 'Un jugador' },
  { value: 'team', label: 'Varios del equipo' },
] as const;

const MODE_HINT = {
  one: 'El vídeo sigue sus jugadas desde su vista.',
  team: 'De 2 a 5 del mismo equipo, cada jugada desde su vista. «Todo el equipo» los marca a todos de una vez.',
} as const satisfies Record<PickMode, string>;

function clipScore(p: DemoPlayer): number {
  return 3 * (p.rounds5k ?? 0) + 2 * (p.rounds4k ?? 0) + 1 * (p.rounds3k ?? 0);
}

function pickRecommended(players: DemoPlayer[]): DemoPlayer | undefined {
  return players.reduce<DemoPlayer | undefined>((best, p) => {
    if (!best) return p;
    const bestScore = clipScore(best);
    const score = clipScore(p);
    return score > bestScore || (score === bestScore && p.rating > best.rating) ? p : best;
  }, undefined);
}

function pickPovRecommended(players: DemoPlayer[]): DemoPlayer | undefined {
  return players.reduce<DemoPlayer | undefined>((best, player) => {
    if (!best) return player;
    return player.rating > best.rating || (player.rating === best.rating && player.kills > best.kills)
      ? player
      : best;
  }, undefined);
}

function SeriesSummary({ mapCount, playerCount }: { mapCount: number; playerCount: number }): ReactNode {
  return (
    <Surface level="z2" radius="card" className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
      <span className="inline-flex items-center gap-2 text-[13px] font-semibold text-(--sp-ink-1)">
        <Users aria-hidden className="size-4 text-(--sp-ink-2)" />
        Serie · {mapCount} mapas
      </span>
      <Badge tone="brand" size="sm">
        estadísticas combinadas · {playerCount} jugadores
      </Badge>
    </Surface>
  );
}

const SIDE_TEXT = { T: 'text-side-t', CT: 'text-side-ct', '': 'text-(--sp-ink-1)' } as const;

function MatchHeader({ match, score }: { match: RosterMatch; score: readonly [PickerScoreSide, PickerScoreSide] }): ReactNode {
  const [left, right] = score;
  return (
    <Surface level="z2" radius="card" className="flex flex-wrap items-baseline gap-x-4 gap-y-1 px-4 py-3">
      <span className="min-w-0 truncate text-[15px] font-semibold text-(--sp-ink-1)">{prettyMapName(match.map)}</span>
      <span
        role="img"
        aria-label={`Marcador ${left.score} a ${right.score}`}
        className="font-mono text-[15px] font-semibold tabular-nums"
      >
        <span className={left.score > right.score ? SIDE_TEXT[left.side] : 'text-(--sp-ink-3)'}>{left.score}</span>
        <span className="text-(--sp-ink-3)"> : </span>
        <span className={right.score > left.score ? SIDE_TEXT[right.side] : 'text-(--sp-ink-3)'}>{right.score}</span>
      </span>
      <span className="font-mono text-xs tabular-nums text-(--sp-ink-3)">{match.rounds} rondas</span>
    </Surface>
  );
}

export function PlayerPicker({
  players: allPlayers,
  onPick,
  match,
  seriesMapCount,
  purpose = 'highlights',
  allowDestinationSwitch = true,
  onCancel,
  faceit,
  onPickMany,
  tone = purpose === 'full-demo' ? 'full' : 'short',
  initialPick = null,
  library = null,
  renderSplit,
}: PlayerPickerProps): ReactNode {
  const players = useMemo(() => pickablePlayers(allPlayers), [allPlayers]);
  const recommended = purpose === 'full-demo' ? pickPovRecommended(players) : pickRecommended(players);
  const picked = (initialPick ?? []).flatMap((id) => players.find((p) => p.steamId === id) ?? []);
  const [selected, setSelected] = useState<string | null>(picked[0]?.steamId ?? null);
  const [mode, setMode] = useState<PickMode>(picked.length > 1 && onPickMany !== undefined ? 'team' : 'one');
  const [team, setTeam] = useState<PickerPlayer[]>(picked.length > 1 ? picked.slice(0, MAX_POV_PLAYERS) : []);

  useEffect(() => {
    setSelected((current) => (current !== null && players.some((player) => player.steamId === current) ? current : null));
    setTeam((current) => current.filter((p) => players.some((player) => player.steamId === p.steamId)));
  }, [players]);

  const isSeries = (seriesMapCount ?? 0) >= 2;
  const canPickMany = onPickMany !== undefined && !isSeries;
  const multi = canPickMany && mode === 'team';
  const byId = new Map(players.map((p) => [p.steamId, p]));
  const selectedPlayer = players.find((p) => p.steamId === selected);
  let chosenIds: string[] = [];
  if (multi) chosenIds = team.map((p) => p.steamId);
  else if (selected !== null) chosenIds = [selected];
  const chosen = new Set(chosenIds);
  const faceitBoard = !isSeries && faceit ? faceit : null;
  const faceitPlayers = faceitBoard?.teams.flatMap((t) => t.players) ?? [];
  const nameOf = (p: PickerPlayer) => faceitPlayers.find((f) => f.steamId === p.steamId)?.nickname ?? p.name;

  const choose = (steamId: string) => {
    const player = byId.get(steamId);
    if (!multi) setSelected(steamId);
    if (!multi || !player) return;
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

  const pickTeam = (steamIds: readonly string[]) =>
    setTeam(steamIds.flatMap((id) => byId.get(id) ?? []).slice(0, MAX_POV_PLAYERS));

  const switchMode = (next: PickMode) => {
    if (next === 'team' && team.length === 0 && selectedPlayer) setTeam([selectedPlayer]);
    setMode(next);
  };

  const faceitSelected = faceitPlayers.find((p) => p.steamId === selected);
  const selectable = new Set(players.map((p) => p.steamId));
  const recommendedLabel = purpose === 'full-demo' ? 'Mejor rendimiento' : 'Recomendado';
  let contextLabel = 'Demo';
  if (isSeries) contextLabel = `Serie · ${seriesMapCount} mapas`;
  else if (match) contextLabel = prettyMapName(match.map);
  let ctaLabel = purpose === 'full-demo' ? 'Continuar a la demo completa' : 'Continuar al Short';
  if (isSeries) ctaLabel = 'Continuar con la serie';
  if (multi) ctaLabel = team.length >= MIN_POV_PLAYERS ? `Analizar ${team.length} jugadores` : 'Analizar jugadores';

  let footLabel = 'Jugador elegido';
  let footName = 'Elige un jugador para continuar';
  let footHint: string | null = null;
  const suggestion = !multi && selectedPlayer === undefined && recommended !== undefined ? recommended : null;
  if (multi) {
    footLabel = team.length > 0 ? `${team.length} ${team.length === 1 ? 'jugador' : 'jugadores'}` : 'Jugadores elegidos';
    footName = team.length > 0 ? team.map(nameOf).join(', ') : 'Elige de 2 a 5 jugadores del mismo equipo';
    if (team.length === 1) footHint = 'Añade otro jugador de su equipo';
  } else if (selectedPlayer) {
    footName = faceitSelected?.nickname ?? selectedPlayer.name;
    if (faceitSelected !== undefined) footLabel = `${footLabel} · cifras de FACEIT`;
  }

  const aces = faceitSelected?.rounds5k ?? selectedPlayer?.rounds5k ?? 0;
  const footStats =
    !multi && selectedPlayer ? (
      <div className="flex flex-wrap gap-2">
        <MetricPill label="Kills" value={faceitSelected?.kills ?? selectedPlayer.kills} tone="brand" mono />
        <MetricPill label="Muertes" value={faceitSelected?.deaths ?? selectedPlayer.deaths} mono />
        {aces > 0 ? <MetricPill label="ACE" value={aces} tone="success" mono /> : null}
      </div>
    ) : null;

  const showMvp = players.some((p) => p.mvps > 0);
  const groups = pickerTeams({ players, match: isSeries ? null : (match ?? null), library: isSeries ? null : library });
  const headerScore = isSeries || !match ? null : pickerScore({ match, library });

  const rostersNode = (
    <div className="flex flex-col gap-4">
      {faceitBoard ? (
        <FaceitRoster
          board={faceitBoard}
          selected={chosen}
          onSelect={choose}
          onSelectTeam={multi ? pickTeam : undefined}
          selectable={selectable}
          recommended={recommended?.steamId}
          recommendedLabel={recommendedLabel}
        />
      ) : null}
      {!faceitBoard && isSeries ? <SeriesSummary mapCount={seriesMapCount ?? 0} playerCount={players.length} /> : null}
      {!faceitBoard && match && headerScore ? <MatchHeader match={match} score={headerScore} /> : null}
      {faceitBoard ? null : (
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
              recommendedId={recommended?.steamId}
              recommendedLabel={recommendedLabel}
              seriesMapCount={isSeries ? (seriesMapCount ?? 0) : null}
              multi={multi}
              showMvp={showMvp}
              onChoose={choose}
              onPickTeam={multi && side !== '' ? () => pickTeam(roster.map((p) => p.steamId)) : undefined}
            />
          ))}
        </div>
      )}
    </div>
  );

  const modeBarNode = canPickMany ? (
    <div className="flex flex-col gap-2">
      <SegmentedControl
        aria-label="Jugadores del vídeo"
        value={mode}
        options={PICK_MODES}
        onValueChange={switchMode}
        className="w-fit"
      />
      <p className="text-xs leading-relaxed text-(--sp-ink-2)">{MODE_HINT[mode]}</p>
    </div>
  ) : null;

  const summaryNode = (
    <div className="flex flex-col gap-3">
      <div className="flex flex-col gap-1">
        <span className="text-xs text-(--sp-ink-3)">
          {contextLabel} · {footLabel}
        </span>
        <p
          className={cn(
            'text-[16px] font-semibold leading-snug',
            multi && team.length < MIN_POV_PLAYERS ? 'text-(--sp-ink-2)' : 'text-(--sp-ink-1)',
          )}
        >
          {footName}
        </p>
        {footHint ? <span className="text-xs text-(--sp-ink-3)">{footHint}</span> : null}
      </div>
      {footStats}
      {suggestion ? (
        <Button
          type="button"
          variant="secondary"
          size="sm"
          className="self-start"
          onClick={() => choose(suggestion.steamId)}
        >
          {recommendedLabel}: elegir a {nameOf(suggestion)}
        </Button>
      ) : null}
    </div>
  );

  const actionsNode = (
    <div className="flex flex-wrap items-center justify-between gap-2">
      {onCancel !== undefined ? <ProduceBackButton back={{ label: 'Atrás', onSelect: onCancel }} /> : <span />}
      <div className="flex flex-wrap items-center gap-2">
        {allowDestinationSwitch && purpose === 'highlights' && !isSeries && !multi ? (
          <Button
            type="button"
            variant="secondary"
            size="md"
            disabled={selected === null}
            onClick={() => selected && onPick(selected, 'full-demo')}
          >
            Preparar demo completa
          </Button>
        ) : null}
        <Button
          type="button"
          variant="primary"
          size="md"
          disabled={multi ? team.length < MIN_POV_PLAYERS : selected === null}
          onClick={() => {
            if (multi) onPickMany?.(team.map((p) => p.steamId));
            else if (selected) onPick(selected, purpose);
          }}
        >
          {ctaLabel}
          <ArrowRight aria-hidden />
        </Button>
      </div>
    </div>
  );

  if (renderSplit) {
    return renderSplit({
      stage: rostersNode,
      inspector: (
        <div className="flex flex-col gap-4">
          {modeBarNode}
          {summaryNode}
        </div>
      ),
      inspectorFooter: actionsNode,
    });
  }

  return (
    <div className="flex flex-col gap-5">
      {modeBarNode}
      {rostersNode}
      <Surface level="z2" radius="card" className="sticky bottom-0 z-20 flex flex-wrap items-center justify-between gap-4 px-5 py-4">
        <div className="min-w-48 flex-1">{summaryNode}</div>
        {actionsNode}
      </Surface>
    </div>
  );
}
