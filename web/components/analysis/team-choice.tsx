'use client';

import type { ReactNode } from 'react';
import Link from 'next/link';
import { Swords, Upload } from 'lucide-react';
import type { LibraryTeam } from '@/lib/api/library';
import type { ProTeamCount } from '@/lib/api/pro-matches';
import { MATCHES_HREF } from '@/lib/clips/routes';
import { currentEdition } from '@/lib/edition-routes';
import { LoadErrorState } from '@/components/records/load-error-state';
import { Button } from '@/components/ui/button';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import type { ListReadState } from '@/hooks/use-list-read';
import { cn } from '@/lib/utils';

const PUBLIC_VALUE = 'hltv:';

export function TeamChoice({
  sentence,
  teams: list,
  loading = false,
  onPick,
  publicTeams = [],
  onPickPublic,
  disabled = false,
  className,
}: {
  sentence: string;
  teams: ListReadState<LibraryTeam>;
  loading?: boolean;
  onPick: (teamId: string) => void;
  publicTeams?: readonly ProTeamCount[];
  onPickPublic?: (team: ProTeamCount) => void;
  disabled?: boolean;
  className?: string;
}): ReactNode {
  const read = list.failure === null ? list.items : [];
  const teams = loading ? null : read;
  const withMatches = (teams ?? []).filter((team) => team.match_count > 0);
  const offered = onPickPublic === undefined ? [] : publicTeams;
  const empty = teams !== null && withMatches.length === 0 && offered.length === 0;
  const web = currentEdition() === 'web';
  const pick = (value: string): void => {
    const hltv = offered.find((team) => `${PUBLIC_VALUE}${team.id}` === value);
    if (hltv !== undefined) onPickPublic?.(hltv);
    else onPick(value);
  };
  const failed = list.failure === null ? null : (
    <LoadErrorState kind={list.failure} title="No se pudieron leer los equipos" onRetry={list.reload} className={className} />
  );
  if (failed !== null && offered.length === 0) return failed;
  return (
    <section aria-label="Elige un equipo" className={cn('flex flex-col items-start gap-3', className)}>
      {failed}
      <p className="measure-read text-body text-fg-2">
        {empty ? 'Aún no hay equipos con partidas analizadas. Importa una demo en Partidas y su equipo aparecerá aquí.' : sentence}
      </p>
      {empty ? (
        <Button asChild variant="outline" size="sm">
          <Link href={web ? '/importar' : MATCHES_HREF}>
            {web ? <Upload aria-hidden /> : <Swords aria-hidden />}
            {web ? 'Importar demos' : 'Ir a Partidas'}
          </Link>
        </Button>
      ) : (
        <Select value="" onValueChange={pick} disabled={teams === null || disabled}>
          <SelectTrigger aria-label="Equipo" className="h-8 w-64 max-w-full text-body-sm">
            <SelectValue placeholder={teams === null ? 'Cargando equipos' : 'Elige un equipo'} />
          </SelectTrigger>
          <SelectContent>
            {withMatches.map((team) => (
              <SelectItem key={team.id} value={team.id}>
                {team.name} ({team.match_count})
              </SelectItem>
            ))}
            {offered.map((team) => (
              <SelectItem key={`${PUBLIC_VALUE}${team.id}`} value={`${PUBLIC_VALUE}${team.id}`}>
                {team.name} ({team.matches} {team.matches === 1 ? 'pública' : 'públicas'})
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      )}
    </section>
  );
}
