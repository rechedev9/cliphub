'use client';

import { useEffect, useState, type ReactNode } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Loader2, RefreshCw, TriangleAlert } from 'lucide-react';
import { api } from '@/lib/api';
import {
  analyzeLibraryDemo,
  getLibraryDemo,
  getLibraryJobDemo,
  getLibraryMatch,
  isLibraryNotFound,
  isLibraryOffline,
  linkLibraryJob,
  type LibraryDemo,
  type LibraryMatch,
} from '@/lib/api/library';
import { MATCHES_HREF, matchHref } from '@/lib/clips/routes';
import { PARSE_STATE_LABEL, demoErrorLabel } from '@/lib/library/partidas';
import { resolvePendingDemoPollInterval } from '@/lib/studio-query/poll-cadence';
import { studioQueryKeys } from '@/lib/studio-query/query-keys';
import { EmptyState } from '@/components/records/empty-state';
import { LoadErrorState } from '@/components/records/load-error-state';
import { LibraryMatchRecord } from '@/components/matches/library-match-record';
import { MatchRecord } from '@/components/matches/match-record';
import { ProMatchNotice } from '@/components/pro-matches/pro-match-notice';
import { useStudioActivity } from '@/components/providers/studio-activity-provider';
import { TacticalWorkspaceSkeleton } from '@/components/tactical/tactical-workspace-skeleton';
import { Button } from '@/components/ui/button';
import { currentEdition } from '@/lib/edition-routes';

type Resolved =
  | { kind: 'loading' }
  | { kind: 'library'; match: LibraryMatch; demo: LibraryDemo }
  | { kind: 'pending'; demo: LibraryDemo; jobId: string | null }
  | { kind: 'legacy' }
  | { kind: 'missing' }
  | { kind: 'offline' }
  | { kind: 'error'; error: unknown };

/**
 * A partida link names either a library match or, from Crear and older
 * links, a job. A job resolves to the library match of its demo, joining the
 * library first when it is not there yet; a job whose demo is gone keeps the
 * Crear record it always had.
 */
async function resolvePartida(id: string): Promise<Resolved> {
  try {
    const match = await getLibraryMatch(id);
    return { kind: 'library', match, demo: await getLibraryDemo(match.demo_id) };
  } catch (error) {
    if (isLibraryOffline(error)) return { kind: 'offline' };
    if (!isLibraryNotFound(error)) throw error;
  }
  const linked = await getLibraryJobDemo(id);
  if (linked !== null) return { kind: 'pending', demo: linked, jobId: id };
  if ((await api.getMatch(id).catch(() => null)) === null) return { kind: 'missing' };
  try {
    return { kind: 'pending', demo: await linkLibraryJob(id), jobId: id };
  } catch {
    return { kind: 'legacy' };
  }
}

/** The /partidas/[id] page: resolves the id, then shows the library record or its scan in progress. */
export function PartidaRecord({ id }: { id: string }): ReactNode {
  const router = useRouter();
  const searchParams = useSearchParams();
  const queryClient = useQueryClient();
  const activity = useStudioActivity();
  const [resolved, setResolved] = useState<Resolved>({ kind: 'loading' });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let active = true;
    setResolved({ kind: 'loading' });
    resolvePartida(id)
      .then((next) => {
        if (!active) return;
        if (next.kind === 'pending') {
          queryClient.setQueryData(studioQueryKeys.library.demo(next.demo.id), next.demo);
        }
        setResolved(next);
      })
      .catch((error: unknown) => {
        if (active) setResolved({ kind: 'error', error });
      });
    return () => {
      active = false;
    };
  }, [id, attempt, queryClient]);

  const pendingDemoId = resolved.kind === 'pending' ? resolved.demo.id : null;
  const pendingInitialMatchId = resolved.kind === 'pending' ? resolved.demo.match_id : undefined;

  const pendingDemoQuery = useQuery<LibraryDemo>({
    queryKey: studioQueryKeys.library.demo(pendingDemoId ?? ''),
    queryFn: () => getLibraryDemo(pendingDemoId ?? ''),
    enabled: pendingDemoId !== null && pendingInitialMatchId === undefined,
    staleTime: 2_000,
    refetchInterval: (query) =>
      resolvePendingDemoPollInterval({
        windowActive: activity.windowActive,
        demo: query.state.data ?? (resolved.kind === 'pending' ? resolved.demo : undefined),
        sseConnected: activity.sseConnected,
      }),
  });

  const pendingDemo = resolved.kind === 'pending' ? (pendingDemoQuery.data ?? resolved.demo) : null;
  const pendingMatchId = pendingDemo?.match_id;

  useEffect(() => {
    if (pendingMatchId === undefined) return;
    const qs = searchParams.toString();
    router.replace(qs === '' ? matchHref(pendingMatchId) : `${matchHref(pendingMatchId)}?${qs}`);
  }, [pendingMatchId, router, searchParams]);

  switch (resolved.kind) {
    case 'loading':
      return <TacticalWorkspaceSkeleton />;
    case 'library':
      if (resolved.demo.source === 'pro') {
        return (
          <div className="flex flex-col gap-4">
            <ProMatchNotice matchId={resolved.match.id} />
            <LibraryMatchRecord key={resolved.match.id} match={resolved.match} demo={resolved.demo} />
          </div>
        );
      }
      return <LibraryMatchRecord key={resolved.match.id} match={resolved.match} demo={resolved.demo} />;
    case 'legacy':
      return <MatchRecord matchId={id} />;
    case 'offline':
      return (
        <LoadErrorState kind="offline" title="No se pudo leer la partida" onRetry={() => setAttempt((n) => n + 1)} />
      );
    case 'error':
      return (
        <LoadErrorState
          error={resolved.error}
          title="No se pudo leer la partida"
          notFoundTitle="Partida no encontrada"
          onRetry={() => setAttempt((n) => n + 1)}
          actions={<AllMatchesLink />}
        />
      );
    case 'missing':
      return <LoadErrorState kind="not_found" title="No se pudo leer la partida" notFoundTitle="Partida no encontrada" actions={<AllMatchesLink />} />;
    case 'pending':
      return (
        <PendingDemo
          demo={pendingDemo ?? resolved.demo}
          onRetry={
            currentEdition() === 'web'
              ? undefined
              : async () => {
                  const next = await analyzeLibraryDemo(resolved.demo.id);
                  queryClient.setQueryData(studioQueryKeys.library.demo(resolved.demo.id), next);
                  setResolved({ kind: 'pending', demo: next, jobId: resolved.jobId });
                }
          }
          onShowCrear={resolved.jobId === null ? undefined : () => setResolved({ kind: 'legacy' })}
        />
      );
  }
}

function AllMatchesLink(): ReactNode {
  return (
    <Button asChild variant="outline" size="sm">
      <Link href={MATCHES_HREF}>Ver partidas</Link>
    </Button>
  );
}

function PendingDemo({
  demo,
  onRetry,
  onShowCrear,
}: {
  demo: LibraryDemo;
  /** Absent in the web edition: the .dem stays in the browser that read it. */
  onRetry?: () => Promise<void>;
  onShowCrear?: () => void;
}): ReactNode {
  const [busy, setBusy] = useState(false);
  if (demo.match_id !== undefined) return <TacticalWorkspaceSkeleton />;
  if (demo.state === 'failed') {
    return (
      <EmptyState
        icon={TriangleAlert}
        title="No se pudo analizar la demo"
        description={
          <>
            <span className="font-mono text-meta break-all">{demo.file_name}</span>
            <span className="mt-1 block">{demoErrorLabel(demo.error_code)}</span>
          </>
        }
        actions={
          <>
            {onRetry === undefined ? null : (
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={busy}
                onClick={() => {
                  setBusy(true);
                  void onRetry().finally(() => setBusy(false));
                }}
              >
                <RefreshCw aria-hidden />
                Reintentar
              </Button>
            )}
            {onShowCrear ? (
              <Button type="button" variant="ghost" size="sm" onClick={onShowCrear}>
                Ver la partida en Crear
              </Button>
            ) : null}
          </>
        }
      />
    );
  }
  return (
    <EmptyState
      icon={Loader2}
      title="Analizando la demo"
      description={
        <>
          <span className="font-mono text-meta break-all">{demo.file_name}</span>
          <span className="mt-1 block">
            {PARSE_STATE_LABEL[demo.state]}. La partida se abre sola cuando el análisis termina: equipos, jugadores, rondas y táctica.
          </span>
        </>
      }
      actions={
        onShowCrear ? (
          <Button type="button" variant="ghost" size="sm" onClick={onShowCrear}>
            Ver la partida en Crear mientras tanto
          </Button>
        ) : undefined
      }
    />
  );
}
