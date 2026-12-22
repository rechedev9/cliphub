import type { DemoPlayer } from '../api/types.ts';

export type PlayerStars = 1 | 2 | 3;

type Jugadas = Pick<DemoPlayer, 'steamId' | 'kills' | 'rounds2k' | 'rounds3k' | 'rounds4k' | 'rounds5k'>;

export type RankedPlayer<P> = { readonly player: P; readonly stars: PlayerStars };

const WEIGHT = { ace: 10, four: 6, three: 3, two: 1 } as const;

function jugadaPoints(player: Jugadas): number {
  return (
    WEIGHT.ace * (player.rounds5k ?? 0) +
    WEIGHT.four * (player.rounds4k ?? 0) +
    WEIGHT.three * (player.rounds3k ?? 0) +
    WEIGHT.two * (player.rounds2k ?? 0)
  );
}

function byJugadas(a: Jugadas, b: Jugadas): number {
  return (
    jugadaPoints(b) - jugadaPoints(a) ||
    (b.rounds5k ?? 0) - (a.rounds5k ?? 0) ||
    (b.rounds4k ?? 0) - (a.rounds4k ?? 0) ||
    b.kills - a.kills ||
    a.steamId.localeCompare(b.steamId)
  );
}

export function rankByJugadas<P extends Jugadas>(players: readonly P[]): RankedPlayer<P>[] {
  const sorted = [...players].sort(byJugadas);
  const best = sorted.length > 0 ? jugadaPoints(sorted[0]) : 0;
  return sorted.map((player, index) => {
    const points = jugadaPoints(player);
    let stars: PlayerStars = 1;
    if (index === 0 || (best > 0 && points * 3 >= best * 2)) stars = 3;
    else if (best > 0 && points * 3 >= best) stars = 2;
    return { player, stars };
  });
}

export function jugadaReason(player: Jugadas, isSeries = false): string {
  const aces = player.rounds5k ?? 0;
  const fours = player.rounds4k ?? 0;
  const threes = player.rounds3k ?? 0;
  if (aces === 1) return 'Hizo un ace';
  if (aces > 1) return `Aces: ${aces}`;
  if (fours === 1) return 'Hizo una ronda de 4 kills';
  if (fours > 1) return `Rondas de 4 kills: ${fours}`;
  if (threes === 1) return 'Hizo una ronda de 3 kills';
  if (threes > 1) return `Rondas de 3 kills: ${threes}`;
  return isSeries ? `Kills en la serie: ${player.kills}` : `Kills en la partida: ${player.kills}`;
}
