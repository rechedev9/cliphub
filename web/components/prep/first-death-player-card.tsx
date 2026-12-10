import type { ReactNode } from 'react';
import type { FirstDeathPlayer } from '@/lib/api/first-death';
import { LIBRARY_ROLES } from '@/lib/api/library';
import type { TacticalSide } from '@/lib/api/tactical';
import { mapRoleChips } from '@/lib/analysis/map-role';
import { ROLE_LABEL } from '@/lib/library/partidas';
import { placeLabel } from '@/lib/tactical-labels';
import { CAPS_LABEL } from '@/components/analysis/scope-field-style';
import { PlayerAvatar } from '@/components/players/player-avatar';
import { RoleChip } from '@/components/ui/role-chip';

export type FirstDeathPick = { steamId: string; callout: string };

const SECONDS = new Intl.NumberFormat('es-ES', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

function libraryRole(role: string): string {
  const known = LIBRARY_ROLES.find((entry) => entry === role);
  return known === undefined || known === 'unknown' ? '' : ROLE_LABEL[known];
}

export function FirstDeathPlayerCard({ player, side, color, picked, onPick }: {
  player: FirstDeathPlayer;
  side: TacticalSide;
  color: string;
  picked: FirstDeathPick | null;
  onPick: (picked: FirstDeathPick) => void;
}): ReactNode {
  const chips = mapRoleChips(side === 'T' ? { t: player.map_role } : { ct: player.map_role }, side);
  const library = libraryRole(player.role);
  return (
    <li className="flex min-w-0 flex-col gap-2 border border-border bg-surface-2 p-3">
      <div className="flex items-center gap-2">
        <PlayerAvatar nickname={player.name} playerID={player.steamid64} size={32} />
        <div className="flex min-w-0 flex-col gap-0.5">
          <p className="flex items-center gap-1.5 truncate text-body font-bold text-fg-1">
            <span aria-hidden className="size-2 shrink-0 rounded-full" style={{ backgroundColor: color }} />
            {player.name}
          </p>
          {chips.length === 0 && library === '' ? null : (
            <p className="flex flex-wrap items-center gap-1">
              {chips.map((chip) => (
                <RoleChip key={chip.side} side={chip.side} label={chip.label} />
              ))}
              {library === '' || chips.length > 0 ? null : <RoleChip label={library} />}
            </p>
          )}
        </div>
      </div>
      <p className="flex items-baseline justify-between gap-2 border-y border-border-subtle py-1.5">
        <span className={CAPS_LABEL}>Rondas jugadas</span>
        <span className="text-body font-bold text-fg-1 tabular-nums">{player.rounds}</span>
      </p>
      {player.zones.length === 0 ? (
        <p className="text-body-sm text-fg-3">Sin datos</p>
      ) : (
        <ol aria-label={`Zonas de ${player.name}`} className="flex flex-col gap-0.5">
          {player.zones.map((zone, rank) => (
            <li key={zone.callout}>
              <button
                type="button"
                aria-pressed={picked?.steamId === player.steamid64 && picked.callout === zone.callout}
                onClick={() => onPick({ steamId: player.steamid64, callout: zone.callout })}
                className="flex w-full items-baseline gap-2 rounded-sm px-1 py-0.5 text-left text-body-sm hover:bg-surface-3 aria-pressed:bg-surface-5"
              >
                <span className="w-3 shrink-0 text-fg-3 tabular-nums">{rank + 1}</span>
                <span className="min-w-0 flex-1 truncate text-fg-1">{placeLabel(zone.callout)}</span>
                <span className="shrink-0 text-fg-2 tabular-nums">{SECONDS.format(zone.seconds)} s</span>
              </button>
            </li>
          ))}
        </ol>
      )}
    </li>
  );
}
