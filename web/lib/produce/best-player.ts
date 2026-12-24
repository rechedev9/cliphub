import type { DemoPlayer } from '../api/types.ts';

type Jugadas = Pick<DemoPlayer, 'steamId' | 'kills' | 'rounds2k' | 'rounds3k' | 'rounds4k' | 'rounds5k'>;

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

export function bestByJugadas<P extends Jugadas>(players: readonly P[]): P | undefined {
  return [...players].sort(byJugadas)[0];
}
