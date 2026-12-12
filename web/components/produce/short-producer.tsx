'use client';
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { ChevronRight, Clapperboard, RefreshCw, Zap } from 'lucide-react';
import { toast } from 'sonner';
import { parseFailureReason } from '@/lib/api/failure-reason';
import { DEFAULT_PRE_ROLL_SECONDS, type EditConfig, type Match, type Play, type RenderFormat } from '@/lib/api/types';
import { GAME_VOLUME_DEFAULT_PERCENT } from '@/lib/api/reel-music';
import { AUTO_SHORTS_MAX_LIMIT } from '@/lib/api/auto-shorts';
import { fetchStorageSpace } from '@/lib/api/video-edit';
import { PRODUCE_FORMAT, RESULTS_HREF, STORAGE_HREF, seriesHref } from '@/lib/clips/routes';
import { FORGE_HINT_LOADING_PRESETS, forgeHint } from '@/lib/forge-hint';
import { shortCreateErrorMessage } from '@/lib/produce/short-create-error';
import {
  PRODUCE_SHORT_CTA,
  PRODUCE_SHORT_DRAFT_RESET,
  PRODUCE_SHORT_DRAFT_RESTORED,
  PRODUCE_SHORT_EMPTY_HINT,
  PRODUCE_SHORT_TITLE,
  PRODUCE_SUMMARY_CTA,
  PRODUCE_SUMMARY_TITLE,
} from '@/lib/produce/copy';
import { addWithoutClashes, BEST_MOMENTS_TARGET_SECONDS, bestMomentsEdit, clashingPlay } from '@/lib/produce/multi-pov';
import { autoPovNotes, autoPovSummary, fetchAutoPov } from '@/lib/produce/auto-pov';
import { defaultShortSettings, isParallax, shortPresetSettings } from '@/lib/produce/short-draft';
import { preRollOf, preRolledPlays, preRolledSelection, timelineSelection, withPreRoll } from '@/lib/produce/pre-roll';
import { summaryStyle, withoutOnePlayerOptions, withSummaryStyle } from '@/lib/produce/summary-style';
import {
  editCtaLabel,
  shortEditNeedsCapture,
  spaceWarning,
  type ShortCaptureChoice,
  type ShortEditSeed,
  type SpaceCheck,
} from '@/lib/produce/edit-capture';
import {
  horizontalCtaLabel,
  horizontalGonePlays,
  horizontalNeedsCapture,
  horizontalNotice,
  withShortComms,
  withShortFraming,
  type HorizontalDraft,
} from '@/lib/produce/horizontal';
import { filterPlays, isFilterActive, NO_PLAY_FILTER, playFilterOptions, type PlayFilter } from '@/lib/produce/play-filter';
import { useShortDraft } from '@/hooks/use-short-draft';
import { useShortChannelStyle } from '@/hooks/use-short-channel-style';
import { shortOverlaysSummary } from '@/lib/produce/channel-style';
import {
  autoPickBestPlays,
  estimatedSelectionSeconds,
  formatClock,
  overTargetNotice,
  roundsSummary,
  selectionTimeline,
  SHORT_TARGET_SECONDS,
  switchReelSelection,
  victimReplaySeconds,
  type ReelSelections,
} from '@/lib/produce/short-selection';
import { editSubtitles, playScope, subtitlesSummary, withSubtitles } from '@/lib/produce/subtitles';
import {
  canForgeReel,
  constrainEditConfig,
  missingAffiliateCode,
  reelCreativeBrief,
  verticalHudAllowed,
  withPresetLimits,
  type MusicBrief,
} from '@/lib/reel-brief';
import { radarAllowed } from '@/lib/radar-overlay';
import { MULTI_PLAYER_CARD_REASON } from '@/lib/player-cards';
import { selectShortsFormat, selectShortsPreset, shortsPresetsForFormat } from '@/lib/reel-format';
import { cn } from '@/lib/utils';
import { useCreateVideoMutation, usePresets } from '@/lib/studio-query/use-videos';
import { Badge } from '@/components/ds/badge';
import { Button, DS_FOCUS_RING } from '@/components/ds/button';
import { Dialog, DialogTrigger } from '@/components/ds/dialog';
import { SegmentedControl } from '@/components/ds/segmented-control';
import { Select } from '@/components/ds/select';
import { StageMonitor } from '@/components/ds/stage-monitor';
import { Surface } from '@/components/ds/surface';
import { WorkspaceSplitLayout } from '@/components/ds/workspace-split-layout';
import { EditOptions } from '@/components/clips/edit-options';
import { PlayList } from '@/components/clips/play-list';
import { SongPickerDialog } from '@/components/clips/song-picker-dialog';
import { MusicCard, MUSIC_VOLUME } from './music-card';
import { ProduceFooter } from './produce-footer';
import { useProduceBack } from './use-produce-back';
import { ShortStoryboard } from './short-storyboard';
import { ShortHero } from './short-hero';
import { roundOrdinals } from '@/lib/produce/round-ordinals';
import { playsInRounds, roundListLabel } from '@/lib/library/analysis-video';
import { ShortStyleComparison } from './short-style-comparison';
import { ShortStyleControls } from './short-style-controls';
import { ShortPreview } from './short-preview';
import { PlayFilters } from './play-filters';
import { AutoShortsDialog } from './auto-shorts-dialog';
import { PreRollPicker, SummaryStylePicker } from './summary-options';
import { SubtitlesPanel } from './subtitles-panel';
import { ChannelStyleBar } from './channel-style-bar';

const SPACE_CHECK_DELAY_MS = 800;

export type ShortProducerProps = {
  matchId: string;
  match: Match;
  plays: Play[];
  deathPlays?: Play[];
  seriesId: string | null;
  focusRounds?: readonly number[] | null;
  format?: RenderFormat;
  editSeed?: ShortEditSeed | null;
  horizontal?: HorizontalDraft | null;
  stepper?: ReactNode;
  topBanner?: ReactNode;
};

export function ShortProducer({
  matchId,
  match,
  plays: killPlays,
  deathPlays: allDeathPlays = [],
  seriesId,
  focusRounds = null,
  format = 'short-9x16',
  editSeed = null,
  horizontal = null,
  stepper,
  topBanner,
}: ShortProducerProps): ReactNode {
  const router = useRouter();
  const presetsQuery = usePresets();
  const createVideoMutation = useCreateVideoMutation();
  const landscape = format === 'landscape-16x9';
  const tone = landscape ? 'summary' : 'short';
  const multiPov = (match.povPlayers?.length ?? 0) > 1;
  const onePlayerSummary = landscape && !multiPov;
  const ownStyle = onePlayerSummary || (landscape && horizontal !== null);
  const framing = horizontal ?? editSeed;
  const { back } = useProduceBack({
    jobId: matchId,
    format: landscape ? PRODUCE_FORMAT.full : PRODUCE_FORMAT.short,
    seriesId,
  });
  const deathPlays = multiPov ? [] : allDeathPlays;
  const targetSeconds = landscape ? BEST_MOMENTS_TARGET_SECONDS : SHORT_TARGET_SECONDS;
  const targetMinutes = Math.round(targetSeconds / 60);

  const shape = (edit: EditConfig, deaths: boolean): EditConfig => {
    let own = edit;
    if (multiPov) own = horizontal ? withPreRoll(edit, DEFAULT_PRE_ROLL_SECONDS) : withoutOnePlayerOptions(edit);
    return landscape
      ? withShortFraming(
          withShortComms(bestMomentsEdit(constrainEditConfig({ ...own, format })), horizontal === null ? null : own),
          framing,
        )
      : constrainEditConfig({ ...own, format, deathReel: deaths, ...(multiPov ? { killCounter: false, statsCard: false } : {}) });
  };

  const presets = useMemo(
    () => presetsQuery.data ?? (presetsQuery.isError ? [] : null),
    [presetsQuery.data, presetsQuery.isError],
  );
  const focusIds = focusRounds ? playsInRounds(killPlays, focusRounds) : [];
  const { saved, undo, settings, updateSettings, resetSettings, discardDraft, loaded, restored, userEdited } = useShortDraft({
    matchId,
    plays: killPlays,
    deathPlays,
    focusIds,
    targetSeconds,
    seed: editSeed?.settings ?? horizontal?.settings ?? null,
    summary: onePlayerSummary,
  });
  const { variant, songId, songTitle, musicVolume, gameVolume } = settings;
  const deathReel = deathPlays.length > 0 && (settings.editConfig.deathReel === true || killPlays.length === 0);
  const channelStyle = useShortChannelStyle({
    enabled: !landscape,
    seeded: editSeed !== null || horizontal !== null,
    draftLoaded: loaded,
    restored,
    userEdited,
    presets,
    settings,
    shapeSettings: (next) => ({ ...next, editConfig: shape(next.editConfig, deathReel) }),
    updateSettings,
  });
  const editConfig = shape(settings.editConfig, deathReel);
  const batch = editConfig.separateShorts === true;
  const plays = deathReel ? deathPlays : killPlays;
  const selectedIds = useMemo(() => new Set(settings.selectedIds), [settings.selectedIds]);
  const [songOpen, setSongOpen] = useState(false);
  const [stylesOpen, setStylesOpen] = useState(false);
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);
  const [autoPov, setAutoPov] = useState<{ ids: string[]; summary: string | null; notes: Map<string, string> } | null>(null);
  const [directing, setDirecting] = useState(false);
  const busy = creating || !loaded;
  const [reelSelections, setReelSelections] = useState<ReelSelections>({ kills: null, deaths: null });
  const [playFilter, setPlayFilter] = useState<PlayFilter>(NO_PLAY_FILTER);
  const filterOptions = useMemo(() => playFilterOptions(plays), [plays]);
  const visiblePlays = useMemo(() => filterPlays(plays, playFilter), [plays, playFilter]);
  const visibleIds = useMemo(() => new Set(visiblePlays.map((play) => play.id)), [visiblePlays]);

  useEffect(() => {
    if (presets !== null && presets.length > 0) {
      updateSettings((cur) => ({ variant: selectShortsFormat(format, cur.variant, presets).variant }), false);
    }
  }, [presets, format, updateSettings]);

  const replay = { victimReplay: editConfig.victimReplay === true, victimReplaySpeed: editConfig.victimReplaySpeed };
  const preRoll = preRollOf(editConfig);
  const { selectedPlays, recorded, positions, move } = timelineSelection(plays, { selectedIds, preRollSeconds: preRoll, manual: settings.manualOrder });
  const rowPlays = preRolledPlays(plays, preRoll);
  const cues = selectionTimeline(recorded, { selectedIds: new Set(recorded.map((play) => play.id)), ...replay });
  const estimatedSeconds = estimatedSelectionSeconds(recorded, replay);
  const capSeconds = onePlayerSummary || batch ? null : targetSeconds;
  const overTarget = capSeconds !== null && estimatedSeconds > capSeconds;
  let batchError: string | null = null;
  if (batch && selectedPlays.length > AUTO_SHORTS_MAX_LIMIT) {
    batchError = `Máximo ${AUTO_SHORTS_MAX_LIMIT} Shorts. Quita jugadas o usa Auto-Shorts para elegir las mejores.`;
  } else if (batch && recorded.length < selectedPlays.length) {
    batchError = 'Hay jugadas que se unen al ampliar el inicio. Elige 3 s antes de cada kill o quita las que se solapan.';
  }
  const overNotice = batchError ?? (
    capSeconds === null
      ? null
      : overTargetNotice({
          totalSeconds: estimatedSeconds,
          targetSeconds: capSeconds,
          replaySeconds: estimatedSeconds - estimatedSelectionSeconds(recorded),
          short: !landscape,
          deathReel,
        }));
  const hiddenSelected = selectedPlays.filter((play) => !visibleIds.has(play.id)).length;
  const codeMissing = missingAffiliateCode(editConfig);
  const visiblePresets = presets === null ? null : shortsPresetsForFormat(presets, format);
  const styleChoices = visiblePresets?.filter((p) => !isParallax(p.name) || p.name === 'parallax') ?? [];
  const selectedStyle = isParallax(variant) ? 'parallax' : variant;
  const presetsFailed = visiblePresets !== null && visiblePresets.length === 0;

  const clashes = useMemo(() => {
    const out = new Map<string, string>();
    for (const play of plays) {
      const other = selectedIds.has(play.id)
        ? undefined
        : clashingPlay(
            play,
            plays.filter((p) => selectedIds.has(p.id)),
          );
      if (other?.player) out.set(play.id, other.player.name);
    }
    return out;
  }, [plays, selectedIds]);

  const autoPovNote =
    autoPov !== null && autoPov.ids.length === selectedIds.size && autoPov.ids.every((id) => selectedIds.has(id))
      ? autoPov.summary
      : null;
  const selectedPreset = visiblePresets?.find((preset) => preset.name === variant) ?? null;
  const style = summaryStyle(editConfig);
  const shownPreset = ownStyle && selectedPreset ? { ...selectedPreset, hudMode: style.hud } : selectedPreset;
  const presetLabel = ownStyle ? style.label : (selectedPreset?.label ?? null);
  const hudAllowed = verticalHudAllowed(selectedPreset);
  const briefItems = reelCreativeBrief(editConfig, shownPreset, musicBriefFor(songTitle, musicVolume, gameVolume));
  const ready =
    !batchError &&
    !codeMissing &&
    canForgeReel({
      creating: busy,
      hasPreset: selectedPreset !== null,
      selectionCount: selectedPlays.length,
    });

  const recordedPreset = editSeed ? presets?.find((preset) => preset.name === editSeed.settings.variant) : undefined;
  const selectedIdList = selectedPlays.map((play) => play.id);
  const nextCapture: ShortCaptureChoice | null =
    selectedPreset === null
      ? null
      : { playIds: selectedIdList, hudMode: selectedPreset.hudMode, edit: withPresetLimits(shape(editConfig, deathReel), selectedPreset) };
  let needsCapture: boolean | null = null;
  if (nextCapture !== null && horizontal !== null) needsCapture = horizontalNeedsCapture(horizontal, nextCapture);
  else if (nextCapture !== null && editSeed !== null) {
    needsCapture = shortEditNeedsCapture(
      {
        playIds: editSeed.settings.selectedIds,
        hudMode: recordedPreset?.hudMode,
        edit: editSeed.settings.editConfig,
      },
      nextCapture,
    );
  }
  const [space, setSpace] = useState<SpaceCheck | null>(null);
  const renderSeconds = Math.round(estimatedSeconds);
  const captureSeconds = needsCapture === false ? 0 : renderSeconds * (editConfig.capture120Fps ? 2 : 1);
  useEffect(() => {
    if (renderSeconds === 0) return;
    const controller = new AbortController();
    const timer = setTimeout(() => {
      void fetchStorageSpace({ captureSeconds, renderSeconds, signal: controller.signal })
        .catch(() => null)
        .then((next) => {
          if (!controller.signal.aborted) setSpace(next);
        });
    }, SPACE_CHECK_DELAY_MS);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [captureSeconds, renderSeconds]);
  const lowSpace = renderSeconds > 0 ? spaceWarning(space) : null;

  function toggleSelect(playId: string): void {
    if (busy) return;
    updateSettings((prev) => {
      const next = new Set(prev.selectedIds);
      if (next.has(playId)) next.delete(playId);
      else if (!clashes.has(playId)) next.add(playId);
      return { selectedIds: [...next] };
    });
  }

  async function chooseAutomatically(): Promise<void> {
    if (busy || directing) return;
    setDirecting(true);
    try {
      const direction = await fetchAutoPov(matchId, {
        targetSeconds,
        extraSeconds: victimReplaySeconds(replay),
        ...(onePlayerSummary ? { preRollSeconds: preRoll } : {}),
      });
      const known = new Set(killPlays.map((play) => play.id));
      const ids = direction.segmentIds.filter((id) => known.has(id));
      if (ids.length === 0) {
        toast('Ninguna jugada para el resumen', {
          description: multiPov
            ? 'Estos jugadores no tienen kills en la demo. Elige las jugadas a mano.'
            : 'El jugador no tiene kills en la demo.',
        });
        return;
      }
      setPlayFilter(NO_PLAY_FILTER);
      updateSettings({ selectedIds: ids, manualOrder: false });
      setAutoPov({ ids, summary: autoPovSummary(direction), notes: autoPovNotes(direction) });
    } catch {
      toast.error('No se pudo elegir automáticamente', {
        description: 'Studio no ha respondido. Prueba de nuevo o elige las jugadas a mano.',
      });
    } finally {
      setDirecting(false);
    }
  }

  function changeEditConfig(next: EditConfig): void {
    if (busy) return;
    updateSettings({ editConfig: shape(next, deathReel) });
  }

  function chooseDeathReel(next: boolean): void {
    if (busy || next === deathReel) return;
    const fallback = (): string[] => [
      ...(next
        ? autoPickBestPlays(deathPlays, { targetSeconds })
        : autoPickBestPlays(killPlays, { ...replay, targetSeconds })),
    ];
    const switched = switchReelSelection(reelSelections, { current: settings.selectedIds, toDeaths: next, fallback });
    setReelSelections(switched.saved);
    setPlayFilter(NO_PLAY_FILTER);
    updateSettings((cur) => ({ editConfig: shape(cur.editConfig, next), selectedIds: switched.selectedIds, manualOrder: false }));
  }

  function chooseVariant(nextVariant: string): void {
    if (busy) return;
    const selected = selectShortsPreset(nextVariant, format, presets ?? []).variant;
    updateSettings((cur) => shortPresetSettings(cur, selected));
  }

  function onChooseSong(chosenId: string, chosenTitle: string): void {
    if (busy) return;
    updateSettings({ songId: chosenId, songTitle: chosenTitle, musicDecided: true });
    setSongOpen(false);
  }

  function resetMusic(): void {
    if (busy) return;
    updateSettings({
      songId: null,
      songTitle: null,
      musicVolume: MUSIC_VOLUME.default,
      gameVolume: GAME_VOLUME_DEFAULT_PERCENT,
      musicDecided: true,
    });
  }

  function startOver(): void {
    if (busy) return;
    const base = {
      ...defaultShortSettings(killPlays, { deathPlays, targetSeconds, summary: onePlayerSummary }),
      variant: selectShortsFormat(format, null, presets ?? []).variant,
    };
    resetSettings(channelStyle.withDefaultStyle(base));
    setReelSelections({ kills: null, deaths: null });
    setCreateError(null);
    setSongOpen(false);
  }

  async function onCreate(): Promise<void> {
    if (!ready) return;
    await startReel(
      selectedPlays.map((play) => play.id),
      withPresetLimits(shape(editConfig, deathReel), selectedPreset),
    );
  }

  async function startReel(playIds: string[], edit: EditConfig): Promise<void> {
    setCreating(true);
    setCreateError(null);
    try {
      const video = await createVideoMutation.mutateAsync({
        matchId,
        playIds,
        mode: songId ? 'music' : 'clean',
        songId: songId ?? undefined,
        musicVolume: songId && musicVolume < MUSIC_VOLUME.max ? musicVolume / 100 : undefined,
        gameVolume: songId ? gameVolume / 100 : undefined,
        variant: variant ?? undefined,
        editConfig: edit,
      });
      discardDraft();
      if (video.status === 'failed') {
        toast.error(failedStartTitle(landscape, batch), { description: parseFailureReason(video.failureReason).message });
      } else if (batch) {
        toast('Lote de Shorts en preparación', {
          description: 'Cada jugada sale como un Short. Sigue el progreso en Mis vídeos.',
        });
      } else if (horizontal !== null && needsCapture === false) {
        toast('Montaje en cola', {
          description: 'Studio monta el horizontal con las jugadas ya grabadas del Short: CS2 no se abre. El Short no cambia.',
        });
      } else if (editSeed !== null && needsCapture === false) {
        toast('Montaje en cola', {
          description: 'Studio vuelve a montar el vídeo con las jugadas ya grabadas: CS2 no se abre. La versión que ya tienes se queda en Versiones.',
        });
      } else {
        toast(landscape ? 'Resumen en preparación' : 'Short en preparación', {
          description: 'Sigue la grabación y el montaje en Mis vídeos.',
        });
      }
      router.push(doneHref);
    } catch (err) {
      setCreateError(shortCreateErrorMessage(err));
      setCreating(false);
    }
  }

  const heroTitle = batch ? `Lote de Shorts · ${match.player ?? match.map}` : producerTitle(match, landscape);
  const musicSummary = songTitle ? `♪ ${songTitle}` : 'Sin música';
  const flow = landscape ? PRODUCE_FORMAT.full : PRODUCE_FORMAT.short;
  const doneHref = seriesId ? seriesHref(seriesId, flow) : RESULTS_HREF;
  const shortCount = `${selectedPlays.length} ${selectedPlays.length === 1 ? 'Short' : 'Shorts'}`;
  const playCount = `${selectedPlays.length} ${selectedPlays.length === 1 ? 'jugada' : 'jugadas'}`;
  const verticalTitle = batch ? 'Lote de Shorts' : 'Short';
  const defaultCta = landscape ? PRODUCE_SUMMARY_CTA : PRODUCE_SHORT_CTA;
  const batchCta = selectedPlays.length ? `Crear ${shortCount}` : 'Crear lote';
  const verticalCta = batch ? batchCta : defaultCta;
  const summary =
    selectedPlays.length > 0 ? (
      <>
        {batch ? shortCount : playCount}
        <span className="text-(--sp-ink-3)"> · </span>
        <span className={overTarget ? 'text-(--sp-warning)' : undefined}>{formatClock(estimatedSeconds)} {batch ? 'en total' : 'aprox.'}</span>
        <span className="text-(--sp-ink-3)"> · </span>
        <span className="text-(--sp-ink-1)">
          {presetLabel ?? (presets === null ? 'Cargando estilo' : 'Estilo pendiente')}
        </span>
        <span className="text-(--sp-ink-3)"> · </span>
        {musicSummary}
        {hiddenSelected ? <span className="mt-1 block text-(--sp-warning)">Incluye {hiddenSelected} {hiddenSelected === 1 ? 'jugada oculta' : 'jugadas ocultas'} por el filtro.</span> : null}
      </>
    ) : null;

  let footerHint = PRODUCE_SHORT_EMPTY_HINT;
  if (selectedPlays.length > 0) {
    footerHint = codeMissing
      ? 'Escribe tu código de afiliado en Textos y gráficos, o quita el banner afiliado.'
      : batchError ?? forgeHint(roundsSummary(selectedPlays), { label: presetLabel, loading: presets === null });
  }

  const noticesNode = (
    <>
      {!batch && recorded.length < selectedPlays.length ? (
        <p role="status" className="text-xs text-(--sp-ink-2)">
          Con {preRoll} s antes de cada kill, las jugadas que se solapan se unen. Tus {selectedPlays.length} jugadas
          quedan en {recorded.length} {recorded.length === 1 ? 'tramo' : 'tramos'}.
        </p>
      ) : null}
      {focusRounds && focusRounds.length > 0 ? (
        <p role="status" className="text-xs text-(--sp-ink-2)">
          {focusIds.length > 0
            ? `Llegas desde el análisis: van elegidas las jugadas de ${focusRounds.length === 1 ? 'la ronda' : 'las rondas'} ${roundListLabel(focusRounds)}.`
            : `El jugador no hace kills en ${focusRounds.length === 1 ? 'la ronda' : 'las rondas'} ${roundListLabel(focusRounds)}: ${onePlayerSummary ? 'van todas sus kills' : 'va la selección automática'}.`}
        </p>
      ) : null}
      {autoPovNote ? (
        <p role="status" className="text-xs text-(--sp-ink-2)">
          {autoPovNote}
        </p>
      ) : null}
      {editSeed ? (
        <p role="status" className="text-xs text-(--sp-ink-2)">
          Editas la versión del {editSeed.date}. La que ya tienes se queda en Versiones.
          {needsCapture === false ? ' Las jugadas ya están grabadas: solo se vuelve a montar.' : null}
          {needsCapture === true ? ' Estos cambios necesitan grabar otra vez con CS2.' : null}
        </p>
      ) : null}
      {horizontal ? (
        <p
          role="status"
          className={cn(
            'text-xs',
            horizontalGonePlays({ draft: horizontal, playIds: selectedIdList }) > 0
              ? 'text-(--sp-warning)'
              : 'text-(--sp-ink-2)',
          )}
        >
          {horizontalNotice({ draft: horizontal, needsCapture, playIds: selectedIdList })}
        </p>
      ) : null}
      {lowSpace ? (
        <p role="status" className="text-xs text-(--sp-warning)">
          {lowSpace}{' '}
          <Link
            href={STORAGE_HREF}
            className={cn(
              'text-(--sp-ink-1) underline decoration-(--sp-hairline-strong) underline-offset-4 hover:decoration-(--sp-ink-1)',
              DS_FOCUS_RING,
            )}
          >
            Liberar espacio en Almacenamiento
          </Link>
        </p>
      ) : null}
      {restored ? (
        <p role="status" className="text-xs text-(--sp-ink-2)">
          {PRODUCE_SHORT_DRAFT_RESTORED}{' '}
          <button
            type="button"
            disabled={busy}
            onClick={startOver}
            className={cn(
              'text-(--sp-ink-1) underline decoration-(--sp-hairline-strong) underline-offset-4 hover:decoration-(--sp-ink-1) disabled:opacity-50',
              DS_FOCUS_RING,
            )}
          >
            {PRODUCE_SHORT_DRAFT_RESET}
          </button>
        </p>
      ) : null}
    </>
  );

  return (
    <Dialog open={stylesOpen} onOpenChange={setStylesOpen}>
      <WorkspaceSplitLayout
        stepper={stepper}
        saveStatus={saved !== null && (saved ? 'Guardado en esta sesión' : <span className="text-(--sp-warning)">Sin guardar</span>)}
        stage={
          <div data-short-workspace="" className="flex min-w-0 flex-col gap-5">
            {!landscape && !deathReel ? (
              <div className="flex flex-wrap items-center gap-2.5">
                <SegmentedControl
                  aria-label="Entrega del vídeo"
                  value={batch ? 'batch' : 'single'}
                  onValueChange={(mode) => changeEditConfig({ ...editConfig, separateShorts: mode === 'batch' })}
                  options={[
                    { value: 'single', label: 'Un Short', disabled: busy },
                    { value: 'batch', label: 'Lote de Shorts', disabled: busy },
                  ]}
                />
                <span className="text-xs text-(--sp-ink-2)">{batch ? 'Un vídeo por jugada en una sola sesión de CS2.' : 'Todas las jugadas elegidas en un vídeo.'}</span>
                <AutoShortsDialog
                  matchId={matchId}
                  plays={killPlays}
                  selected={selectedPlays}
                  filtered={isFilterActive(playFilter) ? visiblePlays : null}
                  disabled={busy}
                  onApply={(ids) => {
                    updateSettings({ selectedIds: ids, manualOrder: false, editConfig: shape({ ...editConfig, separateShorts: true }, false) });
                    setPlayFilter(NO_PLAY_FILTER);
                  }}
                />
              </div>
            ) : null}
            {topBanner}
            <ShortHero
              onMove={busy || batch || multiPov ? undefined : (from, to) => {
                const ids = move(from, to);
                if (ids) updateSettings({ selectedIds: ids, manualOrder: true });
              }}
              undo={busy ? undefined : undo}
              tone={tone}
              title={heroTitle}
              meta={batch ? `${match.map} · Duración total del lote` : match.map}
              cues={cues}
              totalSeconds={estimatedSeconds}
              targetSeconds={capSeconds}
              overNotice={overNotice}
              notices={noticesNode}
            />

            <div className="grid min-w-0 items-start gap-5 xl:grid-cols-[minmax(0,1fr)_210px] 2xl:grid-cols-[minmax(0,1fr)_280px]">
              <div className="flex min-w-0 flex-col gap-3">
                {deathPlays.length > 0 && killPlays.length > 0 ? (
                  <ReelSourceSwitch deathReel={deathReel} disabled={busy} onChange={chooseDeathReel} />
                ) : null}
                <PlayList
                  plays={rowPlays}
                  positions={positions}
                  selectedIds={selectedIds}
                  title={deathReel ? 'Muertes' : 'Jugadas'}
                  tone={tone}
                  toolbar={
                    <div className="flex flex-wrap gap-2">
                      {onePlayerSummary || batch ? null : (
                        <Button
                          type="button"
                          size="sm"
                          variant="secondary"
                          disabled={busy || visiblePlays.length === 0}
                          title={
                            deathReel
                              ? `Deja elegidas las muertes que caben en ${targetMinutes} min. Cambia la selección actual.`
                              : `Cambia la selección por las mejores jugadas que caben en ${targetMinutes} min, contando la repetición si está activa.`
                          }
                          onClick={() =>
                            updateSettings({ manualOrder: false,
                              selectedIds: [
                                ...autoPickBestPlays(
                                  preRolledSelection(visiblePlays, { selectedIds: visibleIds, preRollSeconds: preRoll }),
                                  {
                                    victimReplay: !deathReel && editConfig.victimReplay === true,
                                    victimReplaySpeed: editConfig.victimReplaySpeed,
                                    targetSeconds,
                                  },
                                ),
                              ],
                            })
                          }
                        >
                          <Zap aria-hidden />
                          {deathReel ? `Ajustar a ${targetMinutes} min` : `Elegir las mejores (${targetMinutes} min)`}
                        </Button>
                      )}
                      {(multiPov || onePlayerSummary) && !deathReel && !batch ? (
                        <Button
                          type="button"
                          size="sm"
                          variant="secondary"
                          disabled={busy || killPlays.length === 0}
                          loading={directing}
                          loadingText="Eligiendo…"
                          title={
                            multiPov
                              ? 'Elige jugadores y jugadas como un observador: clutches, duelos, la bomba y las rachas, sin dos vistas a la vez.'
                              : `Elige las mejores jugadas en unos ${targetMinutes} min, como un observador: clutches, duelos, la bomba y las rachas.`
                          }
                          onClick={() => void chooseAutomatically()}
                        >
                          <Clapperboard aria-hidden />
                          {isFilterActive(playFilter) ? 'Elegir en toda la partida' : 'Elegir automáticamente'}
                        </Button>
                      ) : null}
                    </div>
                  }
                  filters={<PlayFilters options={filterOptions} value={playFilter} disabled={busy} onChange={setPlayFilter} />}
                  visibleIds={visibleIds}
                  emptyFiltered={
                    <Surface level="z2" radius="card" className="p-4 text-xs text-(--sp-ink-2)">
                      Ninguna jugada cumple estos filtros. Las elegidas siguen en el vídeo.
                    </Surface>
                  }
                  counter={
                    <span className="font-mono tabular-nums">
                      {selectedPlays.length} de {plays.length}
                      {hiddenSelected > 0
                        ? ` · ${hiddenSelected} ${hiddenSelected === 1 ? 'elegida oculta' : 'elegidas ocultas'} por el filtro`
                        : null}
                    </span>
                  }
                  clashes={multiPov ? clashes : undefined}
                  notes={autoPov?.notes}
                  onToggle={toggleSelect}
                  onSelectAll={() =>
                    !busy && updateSettings({ selectedIds: addWithoutClashes(selectedPlays, visiblePlays).map((play) => play.id) })
                  }
                  onClear={() => !busy && updateSettings({ selectedIds: [] })}
                  onKeepVisible={hiddenSelected > 0 ? () => !busy && updateSettings({ selectedIds: selectedIdList.filter((id) => visibleIds.has(id)) }) : undefined}
                />
              </div>

              <div className="flex min-w-0 flex-col gap-3 xl:sticky xl:top-14">
                <StageMonitor
                  aspect="auto"
                  title="Ejemplo de estilo"
                  subtitle={presetLabel ?? 'Vista previa'}
                  headerActions={
                    <Badge tone="neutral" mono size="sm">
                      {landscape ? '16:9' : '9:16'}
                    </Badge>
                  }
                >
                  <div className="flex flex-col items-center p-3">
                    {shownPreset ? (
                      <ShortPreview
                        preset={shownPreset}
                        edit={withPresetLimits(editConfig, selectedPreset)}
                        map={match.map}
                        player={match.player ?? 'Jugador'}
                        className={landscape ? 'w-full' : 'w-full max-w-56'}
                      />
                    ) : (
                      <div
                        aria-hidden
                        className={cn(
                          'w-full rounded-[var(--sp-radius-card)] bg-(--sp-surface-card)',
                          landscape ? 'aspect-video' : 'mx-auto aspect-[9/16] w-56',
                        )}
                      />
                    )}
                  </div>
                </StageMonitor>
                <p className="text-center text-xs leading-relaxed text-(--sp-ink-3)">
                  {previewCaption(presetLabel, presets === null)}
                </p>
                <ShortStoryboard
                  cues={cues}
                  batch={batch}
                  ordinals={roundOrdinals(plays)}
                  {...(landscape ? { title: 'Guion del resumen', videoLabel: 'Resumen' } : {})}
                />
              </div>
            </div>
          </div>
        }
        inspector={
          <div className="flex flex-col gap-3.5">
            {!landscape ? (
              <ChannelStyleBar
                hasStyle={channelStyle.hasStyle}
                disabled={busy}
                saving={channelStyle.saving}
                onApply={channelStyle.applySavedStyle}
                onSave={() => void channelStyle.saveCurrentAsStyle()}
              />
            ) : null}
            <Surface level="z3" radius="card" aria-labelledby="short-preset-title" className="flex flex-col gap-2.5 p-3.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label id="short-preset-title" htmlFor="short-preset" className="text-[13px] font-semibold text-(--sp-ink-1)">
                  Estilo
                </label>
                {selectedPreset && !ownStyle ? (
                  <DialogTrigger asChild>
                    <Button type="button" variant="ghost" size="sm" disabled={busy}>
                      Comparar estilos
                    </Button>
                  </DialogTrigger>
                ) : null}
              </div>
              {presetsFailed ? (
                <div role="alert" className="flex flex-wrap items-center gap-2 text-xs text-(--sp-ink-2)">
                  <span>No se pudieron cargar los estilos.</span>
                  <Button type="button" variant="secondary" size="sm" onClick={() => void presetsQuery.refetch()}>
                    <RefreshCw aria-hidden />
                    Reintentar
                  </Button>
                </div>
              ) : null}
              {!presetsFailed && ownStyle ? (
                <SummaryStylePicker
                  value={style.hud}
                  disabled={busy}
                  onChange={(hud) => changeEditConfig(withSummaryStyle(editConfig, hud))}
                />
              ) : null}
              {!presetsFailed && !ownStyle ? (
                <Select
                  id="short-preset"
                  value={selectedStyle ?? ''}
                  disabled={busy || visiblePresets === null}
                  onChange={(event) => chooseVariant(event.target.value)}
                >
                  {visiblePresets === null ? <option value="">Cargando estilos…</option> : null}
                  {styleChoices.map((preset) => (
                    <option key={preset.name} value={preset.name}>
                      {preset.label}
                    </option>
                  ))}
                </Select>
              ) : null}
              {!ownStyle && <ShortStyleControls variant={variant} disabled={busy} onSelect={chooseVariant} />}
              {shownPreset?.hudMode === 'clean' && !landscape && (editConfig.centeredKillfeed || editConfig.verticalHud) ? (
                <p className="text-xs text-(--sp-ink-2)">
                  CS2 se graba sin HUD. Studio añade la kill feed centrada. Puedes desactivarla en «Textos y gráficos».
                </p>
              ) : null}
            </Surface>

            {!multiPov && !deathReel ? (
              <Surface
                level="z3"
                radius="card"
                aria-labelledby="short-pre-roll-title"
                className="flex flex-col gap-2.5 p-3.5"
              >
                <h2 id="short-pre-roll-title" className="text-[13px] font-semibold text-(--sp-ink-1)">
                  Antes de cada kill
                </h2>
                <PreRollPicker
                  value={preRoll}
                  disabled={busy}
                  onChange={(seconds) => changeEditConfig(withPreRoll(editConfig, seconds))}
                />
              </Surface>
            ) : null}

            <MusicCard
              tone={tone}
              decided
              songTitle={songTitle}
              musicVolume={musicVolume}
              gameVolume={gameVolume}
              busy={busy}
              onOpenPicker={() => setSongOpen(true)}
              onChooseNone={resetMusic}
              onClear={resetMusic}
              onVolumeChange={(value) => updateSettings({ musicVolume: value })}
              onGameVolumeChange={(value) => updateSettings({ gameVolume: value })}
            />

            <Surface level="z3" radius="card" asChild className="group/overlays p-3.5">
              <details>
                <summary
                  className={cn(
                    'flex min-h-8 cursor-pointer list-none flex-wrap items-center justify-between gap-2 rounded-[var(--sp-radius-control)] [&::-webkit-details-marker]:hidden',
                    DS_FOCUS_RING,
                  )}
                >
                  <span className="text-[13px] font-semibold text-(--sp-ink-1)">Textos y gráficos</span>
                  <span className="flex items-center gap-1.5 text-xs text-(--sp-ink-2)">
                    <span className="wrap-anywhere">{shortOverlaysSummary(withPresetLimits(editConfig, selectedPreset))}</span>
                    <ChevronRight
                      aria-hidden
                      className="size-3.5 text-(--sp-ink-2) transition-transform duration-150 group-open/overlays:rotate-90"
                    />
                  </span>
                </summary>
                <div className="mt-3 border-t border-(--sp-hairline) pt-3">
                  <EditOptions
                    value={editConfig}
                    onChange={changeEditConfig}
                    disabled={busy}
                    killCounter={!multiPov}
                    statsCard={!multiPov}
                    playerCards={{ jobId: matchId, blockedReason: multiPov ? MULTI_PLAYER_CARD_REASON : undefined }}
                    verticalHud={hudAllowed}
                    radar={radarAllowed(selectedPreset)}
                  />
                </div>
              </details>
            </Surface>

            <Surface level="z3" radius="card" asChild className="group/subtitles p-3.5">
              <details>
                <summary
                  className={cn(
                    'flex min-h-8 cursor-pointer list-none flex-wrap items-center justify-between gap-2 rounded-[var(--sp-radius-control)] [&::-webkit-details-marker]:hidden',
                    DS_FOCUS_RING,
                  )}
                >
                  <span className="text-[13px] font-semibold text-(--sp-ink-1)">Subtítulos</span>
                  <span className="flex items-center gap-1.5 text-xs text-(--sp-ink-2)">
                    {subtitlesSummary(editSubtitles(editConfig), editConfig.voiceComms)}
                    <ChevronRight
                      aria-hidden
                      className="size-3.5 text-(--sp-ink-2) transition-transform duration-150 group-open/subtitles:rotate-90"
                    />
                  </span>
                </summary>
                <div className="mt-3 border-t border-(--sp-hairline) pt-3">
                  <SubtitlesPanel
                    jobId={matchId}
                    scope={playScope(selectedPlays)}
                    voices={editConfig.voiceComms}
                    voicesLabel="Comms del equipo"
                    value={editSubtitles(editConfig)}
                    onChange={(next) => changeEditConfig(withSubtitles(editConfig, next))}
                    onVoicesChange={landscape ? undefined : (voiceComms) => changeEditConfig({ ...editConfig, voiceComms })}
                    disabled={busy}
                  />
                </div>
              </details>
            </Surface>
          </div>
        }
        inspectorFooter={
          <ProduceFooter
            ready={ready}
            busy={creating}
            tone={tone}
            eyebrow={landscape ? 'Resumen 16:9' : verticalTitle}
            warning={batchError ? null : overNotice}
            summary={summary}
            hint={footerHint}
            briefItems={briefItems}
            back={back}
            error={createError}
            cta={
              <Button
                type="button"
                variant="primary"
                size="md"
                disabled={!ready}
                loading={creating}
                loadingText="Preparando grabación…"
                onClick={() => void onCreate()}
                className="shrink-0"
              >
                {horizontal
                  ? horizontalCtaLabel(needsCapture)
                  : editCtaLabel({
                      capture: needsCapture === null ? null : { needed: needsCapture, missingRounds: [] },
                      editing: editSeed !== null,
                      fallback: verticalCta,
                    })}
              </Button>
            }
          />
        }
      />

      <SongPickerDialog duration={batch ? Math.max(0, ...cues.map((cue) => cue.seconds)) : estimatedSeconds} open={songOpen} onOpenChange={setSongOpen} onChoose={onChooseSong} selectedSongId={songId} />
      <ShortStyleComparison map={match.map} centered={!landscape && !deathReel && (editConfig.centeredKillfeed === true || editConfig.verticalHud === true)}
        presets={styleChoices} selected={selectedStyle} busy={busy} onSelect={(name) => {
        if (name !== selectedStyle) chooseVariant(name);
        setStylesOpen(false);
      }} />
    </Dialog>
  );
}

function ReelSourceSwitch({
  deathReel,
  disabled,
  onChange,
}: {
  deathReel: boolean;
  disabled: boolean;
  onChange: (deathReel: boolean) => void;
}): ReactNode {
  return (
    <SegmentedControl
      aria-label="Contenido del Short"
      size="sm"
      value={deathReel ? 'deaths' : 'kills'}
      onValueChange={(next) => !disabled && onChange(next === 'deaths')}
      options={[
        { value: 'kills', label: 'Kills', disabled },
        { value: 'deaths', label: 'Muertes', disabled },
      ]}
      className="w-fit"
    />
  );
}

function producerTitle(match: Match, landscape: boolean): string {
  const povNames = (match.povPlayers ?? []).map((player) => player.name);
  const names = povNames.length > 1 ? povNames : [match.player].filter((name): name is string => Boolean(name));
  if (names.length === 0) return landscape ? PRODUCE_SUMMARY_TITLE : PRODUCE_SHORT_TITLE;
  const who = names.length === 1 ? names[0] : `${names.slice(0, -1).join(', ')} y ${names[names.length - 1]}`;
  return landscape ? `El resumen de ${who}` : `El Short de ${who}`;
}

function failedStartTitle(landscape: boolean, batch: boolean): string {
  if (landscape) return 'El resumen no ha empezado';
  return batch ? 'El lote de Shorts no ha empezado' : 'El Short no ha empezado';
}

function musicBriefFor(songTitle: string | null, volumePercent: number, gameVolumePercent: number): MusicBrief {
  if (songTitle) return { status: 'track', title: songTitle, volumePercent, gameVolumePercent };
  return { status: 'none' };
}

function previewCaption(presetLabel: string | null, loading: boolean): string {
  if (presetLabel) {
    return 'Los efectos y gráficos se muestran con datos de ejemplo. Tus jugadas se verán al grabar.';
  }
  return loading ? FORGE_HINT_LOADING_PRESETS : 'Elige un estilo para verlo aquí';
}
