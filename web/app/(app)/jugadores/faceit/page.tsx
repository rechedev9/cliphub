'use client';

import { Suspense, useEffect, useMemo, useState, type FormEvent, type ReactNode } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { RefreshCw, Users } from 'lucide-react';
import {
  FACEIT_CODES,
  FaceitServiceError,
  type FaceitFollowedPlayer,
  type FaceitRanking,
} from '@/lib/api/faceit';
import { FACEIT_NOT_CONFIGURED_CODE, SERVICE_UNAVAILABLE_CODE } from '@/lib/api/types';
import {
  RANKING_CHOICE_KEY,
  RANKING_PAGE,
  RANKING_SIZE,
  initialRankingChoice,
  parseRankingChoice,
  rankingChoiceLabel,
  rankingOptions,
  sameRankingChoice,
  spanishCountryName,
  type RankingChoice,
  type RankingListState,
} from '@/lib/faceit-ranking';
import {
  defaultPlayerTab,
  headerFollowFailure,
  profileFollowFailure,
  type FollowFailure,
  type PlayerTab,
} from '@/lib/followed-players';
import { offlineHint, offlineMessage, offlineTitle } from '@/lib/load-error';
import { BRAND_NAME } from '@/lib/product-name';
import { useDesktopAppInfo } from '@/lib/studio-query/use-settings';
import {
  useFaceitCountries,
  useFaceitRanking,
  useFollowedFaceitPlayers,
  useFollowFaceitPlayerMutation,
  useLookupFaceitPlayer,
  useUnfollowFaceitPlayerMutation,
} from '@/lib/studio-query/use-faceit';
import { Badge } from '@/components/ds/badge';
import { Button } from '@/components/ds/button';
import { EmptyState } from '@/components/ds/empty-state';
import { HubLayout } from '@/components/ds/hub-layout';
import { Surface } from '@/components/ds/surface';
import { FollowPlayerForm } from '@/components/players/follow-player-form';
import { PlayerMatches } from '@/components/players/player-matches';
import { PlayerProfile } from '@/components/players/player-profile';
import { PlayerRail } from '@/components/players/player-rail';
import { PlayerRows } from '@/components/players/player-rows';
import { RankingPanel } from '@/components/players/ranking-panel';

const FACEIT_UNCONFIGURED_HINT =
  'La conexión con FACEIT no está activada en este PC. Puedes cargar una demo descargada desde una sala de FACEIT para empezar a crear.';
const FACEIT_OFFLINE_HINT = offlineMessage();

function savedRankingChoice(): RankingChoice | null {
  try {
    return parseRankingChoice(window.localStorage.getItem(RANKING_CHOICE_KEY));
  } catch {
    return null;
  }
}

function FaceitPlayersSkeleton(): ReactNode {
  return (
    <HubLayout
      title="Jugadores FACEIT"
      description="Sigue jugadores, explora el ranking por país o región y abre sus partidas para descargar demos."
    >
      <div role="status" aria-label="Cargando jugadores" className="grid min-w-0 items-start gap-5 lg:grid-cols-[320px_minmax(0,1fr)]">
        <div className="h-96 animate-pulse rounded-[var(--sp-radius-card)] border border-(--sp-hairline) bg-(--sp-surface-card)" />
        <div className="space-y-4">
          <div className="h-36 animate-pulse rounded-[var(--sp-radius-card)] border border-(--sp-hairline) bg-(--sp-surface-card)" />
          <div className="h-80 animate-pulse rounded-[var(--sp-radius-card)] border border-(--sp-hairline) bg-(--sp-surface-card)" />
        </div>
      </div>
    </HubLayout>
  );
}

export default function FaceitPlayersPage(): ReactNode {
  return (
    <Suspense fallback={<FaceitPlayersSkeleton />}>
      <FaceitPlayersView />
    </Suspense>
  );
}

function FaceitPlayersView(): ReactNode {
  const requestedPlayerId = useSearchParams().get('jugador');
  const followedQuery = useFollowedFaceitPlayers();
  const countriesQuery = useFaceitCountries();
  const appInfoQuery = useDesktopAppInfo();
  const followMutation = useFollowFaceitPlayerMutation();
  const unfollowMutation = useUnfollowFaceitPlayerMutation();

  const [selectedID, setSelectedID] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [actionError, setActionError] = useState<string | null>(null);
  const [followFailure, setFollowFailure] = useState<FollowFailure | null>(null);
  const [chosenTab, setChosenTab] = useState<PlayerTab | null>(null);
  const [savedChoice, setSavedChoice] = useState<RankingChoice | null | undefined>(undefined);
  const [manualChoice, setManualChoice] = useState<RankingChoice | null>(null);
  const [rankingLimit, setRankingLimit] = useState<number>(RANKING_PAGE);
  const [cachedRanking, setCachedRanking] = useState<FaceitRanking | null>(null);
  const [rankingSelectedID, setRankingSelectedID] = useState<string | null>(null);

  useEffect(() => {
    setSavedChoice(savedRankingChoice());
  }, []);

  useEffect(() => {
    if (!requestedPlayerId) return;
    setSelectedID(requestedPlayerId);
    setChosenTab('seguidos');
  }, [requestedPlayerId]);

  const players = useMemo(() => followedQuery.data?.players ?? [], [followedQuery.data?.players]);
  const rosterRefreshing = followedQuery.data?.refreshing ?? false;

  let loadState: 'loading' | 'ready' | 'offline' | 'unconfigured' = 'loading';
  if (followedQuery.data !== undefined) {
    loadState = followedQuery.data.enabled ? 'ready' : 'unconfigured';
  } else if (followedQuery.isError) {
    const err = followedQuery.error;
    loadState = err instanceof FaceitServiceError && err.code === FACEIT_NOT_CONFIGURED_CODE
      ? 'unconfigured'
      : 'offline';
  }

  const tab = chosenTab ?? defaultPlayerTab(players);
  const countries = useMemo(() => countriesQuery.data ?? [], [countriesQuery.data]);
  const options = useMemo(() => rankingOptions(countries, spanishCountryName), [countries]);
  const followedIDs = useMemo(() => new Set(players.map((player) => player.id)), [players]);

  const choice = useMemo<RankingChoice | null>(() => {
    if (manualChoice !== null) return manualChoice;
    if (savedChoice === undefined) return null;
    if (countriesQuery.isLoading && countries.length === 0) return null;
    const localeCountry = typeof appInfoQuery.data?.localeCountry === 'string'
      ? appInfoQuery.data.localeCountry
      : undefined;
    return initialRankingChoice({ saved: savedChoice, systemCountry: localeCountry, countries });
  }, [manualChoice, savedChoice, countriesQuery.isLoading, countries, appInfoQuery.data?.localeCountry]);

  const rankingScope = useMemo(() => {
    if (loadState !== 'ready' || tab !== 'ranking' || choice === null) return null;
    return { kind: choice.kind, code: choice.code, offset: 0, limit: rankingLimit };
  }, [loadState, tab, choice, rankingLimit]);

  const rankingQuery = useFaceitRanking(rankingScope, {
    enabled: rankingScope !== null,
  });

  useEffect(() => {
    if (rankingQuery.data !== undefined) {
      setCachedRanking(rankingQuery.data);
    }
  }, [rankingQuery.data]);

  const rankingMatchesChoice =
    choice !== null
    && cachedRanking !== null
    && sameRankingChoice({ kind: cachedRanking.kind, code: cachedRanking.code }, choice);

  const rankingState = useMemo<RankingListState>(() => {
    if (choice === null) {
      return { choice: null, status: 'idle', players: [], total: 0, fetchedAt: 0, stale: false, loadingMore: false };
    }
    let activeData: FaceitRanking | null = null;
    if (rankingQuery.data && sameRankingChoice({ kind: rankingQuery.data.kind, code: rankingQuery.data.code }, choice)) {
      activeData = rankingQuery.data;
    } else if (rankingMatchesChoice) {
      activeData = cachedRanking;
    }

    if (activeData !== null) {
      const moreFailed = rankingQuery.isError && rankingLimit > RANKING_PAGE;
      const errorCode = rankingQuery.error instanceof FaceitServiceError ? rankingQuery.error.code : 'unknown';
      return {
        choice,
        status: 'ready',
        players: activeData.players,
        total: activeData.total,
        fetchedAt: activeData.fetchedAt,
        stale: activeData.stale,
        staleCode: activeData.staleCode,
        loadingMore: rankingQuery.isFetching && rankingLimit > RANKING_PAGE,
        moreErrorCode: moreFailed ? errorCode : undefined,
      };
    }

    if (rankingQuery.isError) {
      const code = rankingQuery.error instanceof FaceitServiceError ? rankingQuery.error.code : 'unknown';
      return {
        choice,
        status: 'error',
        players: [],
        total: 0,
        fetchedAt: 0,
        stale: false,
        errorCode: code,
        loadingMore: false,
      };
    }

    return { choice, status: 'loading', players: [], total: 0, fetchedAt: 0, stale: false, loadingMore: false };
  }, [choice, rankingQuery.data, rankingQuery.isError, rankingQuery.error, rankingQuery.isFetching, rankingMatchesChoice, cachedRanking, rankingLimit]);

  const followedSelected = players.find((player) => player.id === selectedID) ?? players[0] ?? null;
  const rankingSelected = rankingState.players.find((player) => player.id === rankingSelectedID) ?? rankingState.players[0] ?? null;

  let baseShown: FaceitFollowedPlayer | null = followedSelected;
  if (tab === 'ranking') {
    baseShown = rankingSelected === null
      ? null
      : players.find((player) => player.id === rankingSelected.id) ?? rankingSelected;
  }

  const liveLookup = useLookupFaceitPlayer(baseShown?.nickname, {
    enabled: loadState === 'ready' && baseShown !== null,
  });

  const shown: FaceitFollowedPlayer | null = useMemo(() => {
    if (baseShown === null) return null;
    if (liveLookup.data && liveLookup.data.id === baseShown.id) {
      return { ...baseShown, ...liveLookup.data };
    }
    return baseShown;
  }, [baseShown, liveLookup.data]);

  function chooseRanking(next: RankingChoice): void {
    setManualChoice(next);
    setRankingLimit(RANKING_PAGE);
    setRankingSelectedID(null);
    try {
      window.localStorage.setItem(RANKING_CHOICE_KEY, JSON.stringify(next));
    } catch {
      return;
    }
  }

  function loadMoreRanking(): void {
    if (rankingState.loadingMore) return;
    setRankingLimit((current) => Math.min(RANKING_SIZE, current + RANKING_PAGE));
  }

  async function follow(nickname: string, profileID?: string): Promise<boolean> {
    setChosenTab(tab);
    setActionError(null);
    setFollowFailure(null);
    try {
      const followed = await followMutation.mutateAsync(nickname);
      setSelectedID(followed.id);
      return true;
    } catch (err) {
      setFollowFailure({ message: followErrorMessage(err), profileID });
      return false;
    }
  }

  async function onFollow(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    const nickname = query.trim();
    if (nickname === '' || followMutation.isPending) return;
    if (await follow(nickname)) {
      setQuery('');
      setChosenTab('seguidos');
    }
  }

  async function onUnfollow(playerID: string): Promise<void> {
    if (unfollowMutation.isPending) return;
    setChosenTab(tab);
    setActionError(null);
    setFollowFailure(null);
    try {
      await unfollowMutation.mutateAsync(playerID);
      if (selectedID === playerID) {
        const remaining = players.filter((player) => player.id !== playerID);
        setSelectedID(remaining[0]?.id ?? null);
      }
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'No se pudo dejar de seguir al jugador. Vuelve a intentarlo.');
    }
  }

  const headerError = actionError ?? (loadState === 'offline' ? FACEIT_OFFLINE_HINT : null) ?? headerFollowFailure(followFailure);

  let body: ReactNode;
  if (loadState === 'loading') {
    body = (
      <div role="status" aria-label="Cargando jugadores" className="grid min-w-0 items-start gap-5 lg:grid-cols-[320px_minmax(0,1fr)]">
        <div className="h-96 animate-pulse rounded-[var(--sp-radius-card)] border border-(--sp-hairline) bg-(--sp-surface-card)" />
        <div className="space-y-4">
          <div className="h-36 animate-pulse rounded-[var(--sp-radius-card)] border border-(--sp-hairline) bg-(--sp-surface-card)" />
          <div className="h-80 animate-pulse rounded-[var(--sp-radius-card)] border border-(--sp-hairline) bg-(--sp-surface-card)" />
        </div>
      </div>
    );
  } else if (loadState === 'unconfigured') {
    body = (
      <EmptyState
        icon={<Users />}
        title="FACEIT no está configurado"
        description={FACEIT_UNCONFIGURED_HINT}
        action={
          <Button asChild variant="primary">
            <Link href="/shorts">Cargar una demo</Link>
          </Button>
        }
        secondaryAction={
          <details className="text-left text-xs text-(--sp-ink-2)">
            <summary className="cursor-pointer font-medium text-(--sp-ink-1)">Configuración avanzada de FACEIT</summary>
            <p className="mt-1.5 max-w-md text-(--sp-ink-3)">
              Configura <span className="font-mono text-(--sp-ink-2)">FACEIT_API_KEY</span> en el servicio local y reinicia {BRAND_NAME} para consultar perfiles e historial.
            </p>
          </details>
        }
      />
    );
  } else if (players.length === 0 && loadState === 'offline') {
    body = (
      <EmptyState
        icon={<Users />}
        title={offlineTitle()}
        description={offlineHint()}
        action={
          <Button type="button" variant="secondary" onClick={() => void followedQuery.refetch()}>
            Reintentar
          </Button>
        }
      />
    );
  } else {
    const followedShown = shown !== null && followedIDs.has(shown.id);
    const place = tab === 'ranking' && rankingSelected !== null && choice !== null
      ? `Puesto ${rankingSelected.rank} en ${rankingChoiceLabel(options, choice)}`
      : undefined;

    body = (
      <div className="grid min-w-0 items-start gap-5 lg:grid-cols-[320px_minmax(0,1fr)]">
        <PlayerRail
          tab={tab}
          onTabChange={setChosenTab}
          followedCount={players.length}
          seguidos={
            <PlayerRows
              players={players}
              label="Seguidos"
              selectedID={followedSelected?.id ?? null}
              onSelect={setSelectedID}
              empty="Aún no sigues a nadie. Busca un nick o pega una URL de FACEIT arriba, o sigue a un jugador desde Ranking."
            />
          }
          ranking={
            <RankingPanel
              options={options}
              choice={choice}
              onChoose={chooseRanking}
              list={rankingState}
              onMore={loadMoreRanking}
              onRetry={() => void rankingQuery.refetch()}
              selectedID={rankingSelected?.id ?? null}
              onSelect={setRankingSelectedID}
              followedIDs={followedIDs}
            />
          }
        />

        {shown ? (
          <Surface level="z2" radius="card" className="min-w-0 overflow-hidden lg:sticky lg:top-14" aria-label={`Perfil de ${shown.nickname}`}>
            <PlayerProfile
              player={shown}
              unfollowing={unfollowMutation.isPending}
              place={place}
              onUnfollow={followedShown ? () => void onUnfollow(shown.id) : undefined}
              onFollow={followedShown ? undefined : () => {
                if (!followMutation.isPending) void follow(shown.nickname, shown.id);
              }}
              followError={profileFollowFailure(followFailure, shown.id)}
            />
            <PlayerMatches key={shown.id} playerID={shown.id} enabled={loadState === 'ready'} />
          </Surface>
        ) : (
          <EmptyState
            icon={<Users />}
            title="Selecciona un jugador"
            description="Elige un jugador de tus seguidos o del ranking para ver sus estadísticas y descargar sus demos."
          />
        )}
      </div>
    );
  }

  return (
    <HubLayout
      title="Jugadores FACEIT"
      description="Sigue jugadores, explora el ranking por país o región y abre sus partidas para descargar demos."
      meta={
        rosterRefreshing ? (
          <Badge tone="brand" dot pulse>
            Actualizando ELO…
          </Badge>
        ) : undefined
      }
      actions={
        <div className="flex flex-wrap items-center gap-2">
          {rosterRefreshing ? (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              loading={followedQuery.isFetching}
              onClick={() => void followedQuery.refetch()}
            >
              <RefreshCw aria-hidden className="size-3.5" />
              Actualizar lista
            </Button>
          ) : null}
          <FollowPlayerForm
            query={query}
            onQueryChange={setQuery}
            onSubmit={(event) => void onFollow(event)}
            disabled={loadState !== 'ready'}
            busy={followMutation.isPending}
          />
        </div>
      }
      toolbar={
        headerError && !(loadState === 'offline' && players.length === 0) ? (
          <div role="alert" className="flex w-full flex-wrap items-center justify-between gap-3 text-[13px] text-(--sp-danger)">
            <p>{headerError}</p>
            {loadState === 'offline' && players.length > 0 ? (
              <Button type="button" variant="secondary" size="sm" onClick={() => void followedQuery.refetch()}>
                Reconectar
              </Button>
            ) : null}
          </div>
        ) : undefined
      }
    >
      {body}
    </HubLayout>
  );
}

function followErrorMessage(err: unknown): string {
  if (!(err instanceof FaceitServiceError)) return err instanceof Error ? err.message : 'No se pudo seguir al jugador';
  if (err.code === FACEIT_NOT_CONFIGURED_CODE) return FACEIT_UNCONFIGURED_HINT;
  if (err.code === SERVICE_UNAVAILABLE_CODE) return FACEIT_OFFLINE_HINT;
  if (err.code === FACEIT_CODES.rateLimited) return 'FACEIT está limitando peticiones. Vuelve a intentarlo en unos instantes.';
  if (err.status === 404) return 'Jugador no encontrado. Comprueba el nick o la URL de FACEIT.';
  if (err.status === 409) return 'Ya sigues a 20 jugadores, el máximo. Deja de seguir a alguno para añadir a otro.';
  return err.message;
}
