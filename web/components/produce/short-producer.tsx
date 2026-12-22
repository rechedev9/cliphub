'use client';
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { useRouter } from 'next/navigation';
import { toast } from 'sonner';
import { parseFailureReason } from '@/lib/api/failure-reason';
import { DEFAULT_PRE_ROLL_SECONDS, type EditConfig, type Match, type Play, type RenderFormat } from '@/lib/api/types';
import { GAME_VOLUME_DEFAULT_PERCENT } from '@/lib/api/reel-music';
import { AUTO_SHORTS_MAX_LIMIT } from '@/lib/api/auto-shorts';
import { fetchStorageSpace } from '@/lib/api/video-edit';
import { PRODUCE_FORMAT, RESULTS_HREF, seriesHref } from '@/lib/clips/routes';
import { FORGE_HINT_LOADING_PRESETS, forgeHint } from '@/lib/forge-hint';
import { shortCreateErrorMessage } from '@/lib/produce/short-create-error';
import {
  PRODUCE_SHORT_CTA,
  PRODUCE_SHORT_EMPTY_HINT,
  PRODUCE_SHORT_TITLE,
  PRODUCE_SUMMARY_CTA,
  PRODUCE_SUMMARY_TITLE,
} from '@/lib/produce/copy';
import { addWithoutClashes, BEST_MOMENTS_TARGET_SECONDS, bestMomentsEdit, clashingPlay } from '@/lib/produce/multi-pov';
import { autoPovNotes, autoPovSummary, fetchAutoPov } from '@/lib/produce/auto-pov';
import { defaultShortSettings, shortPresetSettings } from '@/lib/produce/short-draft';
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
  horizontalNeedsCapture,
  withShortComms,
  withShortFraming,
  type HorizontalDraft,
} from '@/lib/produce/horizontal';
import { filterPlays, isFilterActive, NO_PLAY_FILTER, playFilterOptions, type PlayFilter } from '@/lib/produce/play-filter';
import { useShortDraft } from '@/hooks/use-short-draft';
import { useShortChannelStyle } from '@/hooks/use-short-channel-style';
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
import { playScope } from '@/lib/produce/subtitles';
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
import { selectShortsFormat, selectShortsPreset, shortsPresetsForFormat } from '@/lib/reel-format';
import { cn } from '@/lib/utils';
import { useCreateVideoMutation, usePresets } from '@/lib/studio-query/use-videos';
import { Badge } from '@/components/ds/badge';
import { Button } from '@/components/ds/button';
import { StageMonitor } from '@/components/ds/stage-monitor';
import { SongPickerDialog } from '@/components/clips/song-picker-dialog';
import { MUSIC_VOLUME } from './music-options';
import { ProduceFooter } from './produce-footer';
import { useProduceBack } from './use-produce-back';
import { ShortStoryboard } from './short-storyboard';
import { ShortHero } from './short-hero';
import { roundOrdinals } from '@/lib/produce/round-ordinals';
import { playsInRounds } from '@/lib/library/analysis-video';
import { ShortPreview } from './short-preview';
import { AutoShortsDialog } from './auto-shorts-dialog';
import { shortOptionBlocks, type ShortOptionId } from '@/lib/produce/option-summaries';
import { useOptionsPanel } from '@/hooks/use-options-panel';
import { CreationLayout } from '@/components/ds/creation-layout';
import { OptionsPanelButton } from '@/components/ds/options-panel';
import { ShortNotices } from './short-notices';
import type { VideoKindChoice } from './video-kind-option';
import { ShortOptionsPanel } from './short-options-panel';

const SPACE_CHECK_DELAY_MS = 800;
const PORTRAIT_PREVIEW = 'w-[min(100%,20rem,calc((100dvh-19rem)*9/16))]';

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
  videoKind?: VideoKindChoice | undefined;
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
  videoKind,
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
  const panel = useOptionsPanel<ShortOptionId>(videoKind?.justChosen ? 'kind' : null);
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
  const sentEdit = withPresetLimits(editConfig, selectedPreset);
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

  function select(ids: string[]): void {
    if (!busy) updateSettings({ selectedIds: ids });
  }

  function fitTarget(): void {
    const candidates = preRolledSelection(visiblePlays, { selectedIds: visibleIds, preRollSeconds: preRoll });
    const ids = autoPickBestPlays(candidates, {
      victimReplay: !deathReel && editConfig.victimReplay === true,
      victimReplaySpeed: editConfig.victimReplaySpeed,
      targetSeconds,
    });
    updateSettings({ manualOrder: false, selectedIds: [...ids] });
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
  let styleLabel = presetLabel ?? (presets === null ? 'Cargando estilo' : 'Estilo pendiente');
  let footerHint = PRODUCE_SHORT_EMPTY_HINT;
  let hintRow: ShortOptionId | null = 'plays';
  if (presetsFailed) styleLabel = 'No se pudieron cargar los estilos.';
  if (selectedPlays.length > 0) {
    if (codeMissing) {
      footerHint = 'Escribe tu código en «Banner afiliado» o quita el banner.';
      hintRow = 'affiliate';
    } else if (batchError) {
      footerHint = batchError;
    } else {
      footerHint = presetsFailed
        ? 'No se pudieron cargar los estilos.'
        : forgeHint(roundsSummary(selectedPlays), { label: presetLabel, loading: presets === null });
      hintRow = presets !== null && selectedPreset === null ? 'style' : null;
    }
  }

  const summary =
    selectedPlays.length > 0 ? (
      <>
        {batch ? shortCount : playCount}
        <span className="text-(--sp-ink-3)"> · </span>
        <span className={overTarget ? 'text-(--sp-warning)' : undefined}>{formatClock(estimatedSeconds)} {batch ? 'en total' : 'aprox.'}</span>
        <span className="text-(--sp-ink-3)"> · </span>
        <span className="text-(--sp-ink-1)">{styleLabel}</span>
        <span className="text-(--sp-ink-3)"> · </span>
        {musicSummary}
        {hiddenSelected ? <span className="mt-1 block text-(--sp-warning)">Incluye {hiddenSelected} {hiddenSelected === 1 ? 'jugada oculta' : 'jugadas ocultas'} por el filtro.</span> : null}
      </>
    ) : null;

  return (
    <>
      <CreationLayout
        stepper={stepper}
        banner={topBanner}
        stageShape={landscape ? 'landscape' : 'portrait'}
        saveStatus={saved !== null && (saved ? 'Guardado en esta sesión' : <span className="text-(--sp-warning)">Sin guardar</span>)}
        stage={
          <div className="flex min-w-0 flex-col gap-3">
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
                    edit={sentEdit}
                    map={match.map}
                    player={match.player ?? 'Jugador'}
                    className={landscape ? 'w-full' : PORTRAIT_PREVIEW}
                  />
                ) : (
                  <div
                    aria-hidden
                    className={cn(
                      'rounded-[var(--sp-radius-card)] bg-(--sp-surface-card)',
                      landscape ? 'aspect-video w-full' : cn('aspect-[9/16]', PORTRAIT_PREVIEW),
                    )}
                  />
                )}
              </div>
            </StageMonitor>
            <p className="text-center text-xs leading-relaxed text-(--sp-ink-3)">
              {previewCaption(presetLabel, presets === null)}
            </p>
          </div>
        }
        actions={
          <ProduceFooter
            ready={ready}
            busy={creating}
            tone={tone}
            eyebrow={landscape ? 'Resumen 16:9' : verticalTitle}
            warning={batchError ? null : overNotice}
            summary={summary}
            hint={footerHint}
            onHintAction={hintRow === null ? undefined : () => panel.show(hintRow)}
            briefItems={briefItems}
            back={back}
            error={createError}
            cta={
              <>
                <OptionsPanelButton aria-expanded={panel.open} onClick={() => panel.show()} />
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
              </>
            }
          />
        }
      >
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
          notices={
            <ShortNotices
              merged={!batch && recorded.length < selectedPlays.length ? { preRoll, plays: selectedPlays.length, stretches: recorded.length } : null}
              focus={focusRounds && focusRounds.length > 0 ? { rounds: focusRounds, found: focusIds.length > 0, summary: onePlayerSummary } : null}
              autoPov={autoPovNote}
              editDate={editSeed?.date ?? null}
              horizontal={horizontal}
              needsCapture={needsCapture}
              playIds={selectedIdList}
              lowSpace={lowSpace}
              restored={restored}
              busy={busy}
              onStartOver={startOver}
            />
          }
        />
        <ShortStoryboard
          cues={cues}
          batch={batch}
          ordinals={roundOrdinals(plays)}
          {...(landscape ? { title: 'Guion del resumen', videoLabel: 'Resumen' } : {})}
        />
      </CreationLayout>

      <ShortOptionsPanel
        panel={panel}
        status={
          <>
            {summary ?? footerHint}
            {overNotice ? <span className="mt-1 block text-(--sp-warning)">{overNotice}</span> : null}
          </>
        }
        jobId={matchId}
        landscape={landscape}
        videoKind={videoKind}
        multiPov={multiPov}
        blocks={shortOptionBlocks({ multiPov, deathReel, hasKills: killPlays.length > 0, hasDeaths: deathPlays.length > 0 })}
        edit={editConfig}
        sentEdit={sentEdit}
        onEdit={changeEditConfig}
        disabled={busy}
        limits={{ verticalHud: verticalHudAllowed(selectedPreset), radar: radarAllowed(selectedPreset) }}
        scope={playScope(selectedPlays)}
        playsDetail={selectedPlays.length > 0 ? `${playCount} · ${formatClock(estimatedSeconds)}` : PRODUCE_SHORT_EMPTY_HINT}
        plays={{
          plays: rowPlays,
          positions,
          selectedIds,
          visibleIds,
          hiddenSelected,
          deathReel,
          tone,
          targetMinutes,
          disabled: busy,
          filters: { options: filterOptions, value: playFilter, onChange: setPlayFilter },
          clashes: multiPov ? clashes : undefined,
          notes: autoPov?.notes,
          onFitTarget: onePlayerSummary || batch ? undefined : fitTarget,
          direct:
            (multiPov || onePlayerSummary) && !deathReel && !batch
              ? { several: multiPov, busy: directing, available: killPlays.length > 0, onDirect: () => void chooseAutomatically() }
              : undefined,
          onToggle: toggleSelect,
          onSelectAll: () => select(addWithoutClashes(selectedPlays, visiblePlays).map((play) => play.id)),
          onClear: () => select([]),
          onKeepVisible: () => select(selectedIdList.filter((id) => visibleIds.has(id))),
        }}
        autoShorts={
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
        }
        onDeathReel={chooseDeathReel}
        style={{
          presets: visiblePresets,
          variant,
          map: match.map,
          centered: !landscape && !deathReel && (editConfig.centeredKillfeed === true || editConfig.verticalHud === true),
          hudNote: shownPreset?.hudMode === 'clean' && !landscape && (editConfig.centeredKillfeed === true || editConfig.verticalHud === true),
          disabled: busy,
          summaryHud: ownStyle ? style.hud : null,
          onSummaryHud: (hud) => changeEditConfig(withSummaryStyle(editConfig, hud)),
          onSelect: chooseVariant,
          onRetry: () => void presetsQuery.refetch(),
        }}
        styleLabel={styleLabel}
        savedStyle={{
          exists: channelStyle.hasStyle,
          saving: channelStyle.saving,
          onApply: channelStyle.applySavedStyle,
          onSave: () => void channelStyle.saveCurrentAsStyle(),
        }}
        music={{
          songTitle,
          musicVolume,
          gameVolume,
          busy,
          onOpenPicker: () => setSongOpen(true),
          onClear: resetMusic,
          onVolumeChange: (value) => updateSettings({ musicVolume: value }),
          onGameVolumeChange: (value) => updateSettings({ gameVolume: value }),
        }}
      />

      <SongPickerDialog
        duration={batch ? Math.max(0, ...cues.map((cue) => cue.seconds)) : estimatedSeconds}
        open={songOpen}
        onOpenChange={setSongOpen}
        onChoose={onChooseSong}
        selectedSongId={songId}
      />
    </>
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
