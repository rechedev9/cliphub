'use client';

import { useMemo, useState, type ReactNode } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Shield } from 'lucide-react';
import { useTeamAnalysis, useTeamList } from '@/hooks/use-team-analysis';
import { usePublicTeamSync, usePublicTeams } from '@/hooks/use-public-team';
import { importProTeam, type ProTeamCount } from '@/lib/api/pro-matches';
import { PUBLIC_TEAM_DAYS, publicOnlyTeams, syncPublicTeam } from '@/lib/analysis/public-team';
import { patternsHref } from '@/lib/analysis/pattern-canvas-mode';
import { TeamChoice } from '@/components/analysis/team-choice';
import { ImportDemosButton } from '@/components/matches/import-demos-button';
import { EmptyState } from '@/components/records/empty-state';
import { LoadErrorState } from '@/components/records/load-error-state';
import { useDocumentTitle } from '@/components/shell/route-title';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { PatternsCanvas } from './patterns-canvas';
import { BRAND_NAME } from '@/lib/product-name';

/** The Buscador de patrones without a team: one sentence and the team select. */
type OpeningState = 'loading' | 'offline' | 'unreadable';

const OPENING_LINE: Record<OpeningState, (name: string) => string> = {
  loading: (name) => `Trayendo las partidas públicas de ${name}…`,
  offline: (name) => `No se pudieron traer las partidas públicas de ${name}. Comprueba la conexión y vuelve a elegirlo.`,
  unreadable: (name) => `El servidor no tiene ningún mapa legible de ${name}. Prueba con otro equipo.`,
};

export function PatternsIndex(): ReactNode {
  const router = useRouter();
  const teams = useTeamList();
  const publicTeams = usePublicTeams();
  const offered = useMemo(() => publicOnlyTeams(teams.items ?? [], publicTeams ?? []), [teams.items, publicTeams]);
  const [opening, setOpening] = useState<{ name: string; state: OpeningState } | null>(null);
  useDocumentTitle(`Buscador de patrones · ${BRAND_NAME}`);
  const openPublic = (team: ProTeamCount): void => {
    setOpening({ name: team.name, state: 'loading' });
    syncPublicTeam({ hltvId: team.id, call: importProTeam, onBatch: (progress) => progress.teamId === null })
      .then((progress) => {
        if (progress.teamId === null) setOpening({ name: team.name, state: 'unreadable' });
        else router.push(patternsHref(progress.teamId));
      })
      .catch(() => setOpening({ name: team.name, state: 'offline' }));
  };
  return (
    <div className="mx-auto flex w-full max-w-[59.375rem] flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="flex items-baseline gap-2 text-title font-semibold text-fg-1">
          <span aria-hidden className="text-slash">
            /
          </span>
          Buscador de patrones
        </h1>
        <ImportDemosButton />
      </div>
      <TeamChoice
        sentence={`Elige el equipo del que quieres buscar granadas, posiciones de jugadores y patrones sobre el mapa. La búsqueda junta tus demos con todas sus partidas públicas de los últimos ${PUBLIC_TEAM_DAYS} días.`}
        teams={teams}
        loading={publicTeams === null}
        onPick={(teamId) => router.push(patternsHref(teamId))}
        publicTeams={offered}
        onPickPublic={openPublic}
        disabled={opening?.state === 'loading'}
      />
      {opening === null ? null : (
        <p role="status" className="text-body-sm text-fg-2">
          {OPENING_LINE[opening.state](opening.name)}
        </p>
      )}
    </div>
  );
}

/** The Buscador de patrones of one team: reads the team and opens the canvas. */
export function PatternsWorkspace({ teamId }: { teamId: string }): ReactNode {
  const router = useRouter();
  const { state, reload } = useTeamAnalysis(teamId);
  const publicSync = usePublicTeamSync(teamId, reload);
  useDocumentTitle(state.kind === 'ready' ? `${state.data.team.name} · Buscador de patrones · ${BRAND_NAME}` : `Buscador de patrones · ${BRAND_NAME}`);
  if (state.kind === 'loading') {
    return (
      <div role="status" aria-label="Cargando el equipo" className="grid gap-2 lg:grid-cols-[18rem_minmax(0,1fr)_20rem]">
        <Skeleton className="h-96 w-full" />
        <Skeleton className="aspect-square w-full" />
        <Skeleton className="h-96 w-full" />
      </div>
    );
  }
  if (state.kind === 'missing') {
    return (
      <EmptyState
        icon={Shield}
        title="Equipo no encontrado"
        description="Puede que se haya fusionado con otro equipo o que el enlace sea antiguo."
        actions={
          <Button asChild variant="outline" size="sm">
            <Link href={patternsHref('')}>Elegir otro equipo</Link>
          </Button>
        }
      />
    );
  }
  if (state.kind === 'failed') {
    return (
      <LoadErrorState error={state.error} title="No se pudo leer el equipo" onRetry={reload} />
    );
  }
  return <PatternsCanvas analysis={state.data} onTeam={(next) => router.push(patternsHref(next))} onImported={reload} publicSync={publicSync} />;
}
