'use client';

import type { ReactNode } from 'react';
import { streamVariantMeta, type StreamEditPlan, type StreamJob, type StreamVariant } from '@/lib/api/streams';
import { isKeyDropBannerStyle, type Song } from '@/lib/api/types';
import { killFeedDefaultPosition } from '@/lib/streams/kill-feed';
import { STREAMER_NICK_RE } from '@/lib/streams/plan';
import { gameplayFrame, SOURCE_FRAME, zoomGameplayFrame } from '@/lib/streams/game-framing';
import { Button } from '@/components/ds/button';
import { Slider } from '@/components/ds/slider';
import { useStreamFrame } from '@/components/streams/stream-frame-session';
import { StreamBannerControls } from '@/components/streams/banner-controls';
import { isKeyDropCodeValid, StreamKeyDropBannerControls } from '@/components/streams/keydrop-banner-controls';
import { StreamKillFeedControls } from '@/components/streams/kill-feed-controls';
import { StreamMusicCard } from '@/components/streams/music-card';
import type { StreamBannerActions } from '@/components/streams/stream-banner-actions';
import { StreamLayoutBar } from '@/components/streams/stream-layout-bar';
import { CropPicker } from '@/components/streams/crop-picker';
import { clipStretch, StreamSubtitlesPanel, type StreamSubtitlesVideo } from '@/components/streams/stream-subtitles-panel';

function GameFraming({
  plan,
  busy,
  onPlanChange,
}: {
  plan: StreamEditPlan;
  busy: boolean;
  onPlanChange: (plan: StreamEditPlan) => void;
}): ReactNode {
  const { sourceWidth: width, sourceHeight: height } = useStreamFrame();
  if (!width || !height) return null;
  const base = gameplayFrame({ width, height });
  const frame = gameplayFrame({ width, height }, plan.gameplay_crop);
  const percent = Math.round((100 * base.width) / frame.width);
  return (
    <div className="flex flex-col gap-2 text-xs text-(--sp-ink-2)">
      <div className="flex items-center justify-between gap-2">
        <label htmlFor="gameplay-zoom" className="font-semibold text-(--sp-ink-1)">Zoom del juego · {percent} %</label>
        <Button size="sm" variant="ghost" disabled={busy} onClick={() => onPlanChange({ ...plan, gameplay_crop: SOURCE_FRAME })}>
          Restablecer encuadre
        </Button>
      </div>
      <Slider
        id="gameplay-zoom"
        min={100}
        max={Math.max(300, percent)}
        step={1}
        value={percent}
        disabled={busy}
        onChange={(event) => onPlanChange({ ...plan, gameplay_crop: zoomGameplayFrame({ base, frame, zoom: Number(event.target.value) / 100 }) })}
      />
      <div className="flex aspect-video">
        <CropPicker
          gameplay
          rect={plan.gameplay_crop ?? SOURCE_FRAME}
          disabled={busy}
          onChange={(rect) => onPlanChange({ ...plan, gameplay_crop: rect })}
        />
      </div>
      <p>El encuadre se aplica a todos los Shorts de este proyecto.</p>
    </div>
  );
}

export function StreamLookStep({
  job,
  plan,
  banners,
  songs,
  busy,
  subtitlesVideo,
  renderKey,
  onSubtitlesStale,
  onPlanChange,
  cameraVariant,
  onCameraVariantChange,
  shortsSettings,
}: {
  cameraVariant: StreamVariant;
  onCameraVariantChange: (variant: StreamVariant) => void;
  job: StreamJob;
  plan: StreamEditPlan;
  subtitlesVideo: StreamSubtitlesVideo | null;
  renderKey: string;
  onSubtitlesStale: (stale: boolean) => void;
  banners: StreamBannerActions;
  songs: Song[] | null;
  busy: boolean;
  onPlanChange: (plan: StreamEditPlan) => void;
  shortsSettings: ReactNode;
}): ReactNode {
  const variantMeta = streamVariantMeta(plan.variant);
  const setVariant = (variant: StreamVariant) => onPlanChange({ ...plan, variant });
  const setMusicKey = (key: string) => onPlanChange({ ...plan, music: key ? { key, volume: plan.music?.volume } : {} });
  const setMusicVolume = (volume: number) => onPlanChange({ ...plan, music: { key: plan.music?.key, volume } });
  const setGrade = (grade: boolean) => onPlanChange({ ...plan, effects: { grade } });
  const killFeed = plan.kill_feed ?? {};
  const killFeedPosition =
    killFeed.position_y ??
    killFeedDefaultPosition({
      variant: plan.variant,
      gameplayCrop: plan.gameplay_crop ?? { x: 0, y: 0, width: 1, height: 1 },
      width: job.probe?.width ?? 0,
      height: job.probe?.height ?? 0,
    });
  const setKillFeedCentered = (centered: boolean) =>
    onPlanChange({ ...plan, kill_feed: centered ? { ...killFeed, centered } : {} });
  const setKillFeedPosition = (position_y: number) => onPlanChange({ ...plan, kill_feed: { ...killFeed, position_y } });
  const resetKillFeedPosition = () => onPlanChange({ ...plan, kill_feed: { centered: killFeed.centered } });
  const stretches = plan.clips.map(clipStretch);
  const withoutCamera = plan.variant === 'streamer-fullframe-nocam';
  const toggleCamera = () => {
    if (variantMeta.needsFaceCrop) onCameraVariantChange(plan.variant);
    setVariant(withoutCamera ? cameraVariant : 'streamer-fullframe-nocam');
  };
  let help = 'Un toque coloca la cámara; arrastra el marco o su esquina para ajustarla.';
  if (!variantMeta.needsFaceCrop) help = 'El Short llevará solo la partida.';
  if (variantMeta.landscape) help = 'El vídeo horizontal lleva solo la partida.';

  return (
    <>
      <p className="text-xs text-(--sp-ink-2)">{help}</p>
      {variantMeta.landscape ? null : (
        <Button variant="secondary" className={withoutCamera ? 'border-(--sp-brand-pulse)' : undefined} aria-pressed={withoutCamera} disabled={busy} onClick={toggleCamera}>
          No salgo en el vídeo
        </Button>
      )}
      <details className="rounded-[var(--sp-radius-control)] border border-(--sp-hairline) bg-(--sp-surface-card) p-3">
        <summary className="cursor-pointer select-none font-display text-xs font-semibold text-(--sp-ink-1)">Personalizar</summary>
        <div className="mt-3 flex flex-col gap-4">
      {shortsSettings}
      {variantMeta.needsFaceCrop ? <StreamLayoutBar faceOnly variant={plan.variant} disabled={busy} onVariantChange={setVariant} /> : null}
      {!variantMeta.needsFaceCrop && !variantMeta.landscape ? <GameFraming plan={plan} busy={busy} onPlanChange={onPlanChange} /> : null}
      {variantMeta.needsFaceCrop && plan.gameplay_crop && (plan.gameplay_crop.width < 1 || plan.gameplay_crop.height < 1) ? (
        <Button size="sm" variant="secondary" disabled={busy} onClick={() => onPlanChange({ ...plan, gameplay_crop: SOURCE_FRAME })}>
          Restablecer encuadre del juego
        </Button>
      ) : null}
      <StreamKillFeedControls
        centered={killFeed.centered ?? false}
        position={killFeedPosition}
        hasExplicitPosition={killFeed.position_y !== undefined}
        busy={busy}
        onCenteredChange={setKillFeedCentered}
        onPositionChange={setKillFeedPosition}
        onResetPosition={resetKillFeedPosition}
      />
      <details id="stream-banners" className="rounded-[var(--sp-radius-control)] border border-(--sp-hairline) bg-(--sp-surface-card) p-3">
        <summary className="cursor-pointer select-none font-display text-xs font-semibold text-(--sp-ink-1)">
          Banners · opcional
        </summary>
        <div className="mt-3 flex flex-col gap-3">
          <StreamBannerControls
            nick={plan.streamer_banner?.nick ?? ''}
            nickValid={STREAMER_NICK_RE.test(plan.streamer_banner?.nick?.trim() ?? '')}
            platform={banners.bannerPlatform}
            position={banners.bannerPosition}
            hasExplicitPosition={plan.streamer_banner?.position_y !== undefined}
            slideEnabled={plan.streamer_banner?.slide_enabled ?? false}
            busy={busy}
            onNickChange={banners.setStreamerNick}
            onPlatformChange={banners.setStreamerPlatform}
            onPositionChange={banners.setStreamerPosition}
            onResetPosition={banners.resetStreamerPosition}
            onSlideChange={banners.setStreamerSlide}
          />
          <StreamKeyDropBannerControls
            family={plan.keydrop_banner?.family ?? ''}
            style={isKeyDropBannerStyle(plan.keydrop_banner?.style) ? plan.keydrop_banner.style : ''}
            code={plan.keydrop_banner?.code ?? ''}
            codeValid={isKeyDropCodeValid(plan.keydrop_banner?.code ?? '')}
            position={banners.keyDropPosition}
            hasExplicitPosition={plan.keydrop_banner?.position_y !== undefined}
            slideEnabled={plan.keydrop_banner?.slide_enabled ?? false}
            startSeconds={banners.keyDropStart}
            endSeconds={banners.keyDropEnd}
            clipDurationSeconds={banners.longestClipSeconds}
            busy={busy}
            onFamilyChange={banners.setKeyDropFamily}
            onStyleChange={banners.setKeyDropStyle}
            onCodeChange={banners.setKeyDropCode}
            onPositionChange={banners.setKeyDropPosition}
            onResetPosition={banners.resetKeyDropPosition}
            onSlideChange={banners.setKeyDropSlide}
            onStartChange={banners.setKeyDropStart}
            onEndChange={banners.setKeyDropEnd}
          />
        </div>
      </details>
      <details className="rounded-[var(--sp-radius-control)] border border-(--sp-hairline) bg-(--sp-surface-card) p-3">
        <summary className="cursor-pointer select-none font-display text-xs font-semibold text-(--sp-ink-1)">
          Música y realce de color · opcional
        </summary>
        <div className="mt-3 flex flex-col gap-3">
          <StreamMusicCard
            songs={songs}
            musicKey={plan.music?.key ?? ''}
            volume={plan.music?.volume ?? 0.25}
            grade={plan.effects?.grade ?? false}
            busy={busy}
            onMusicKey={setMusicKey}
            onMusicVolume={setMusicVolume}
            onGrade={setGrade}
          />
        </div>
      </details>
      <details className="rounded-[var(--sp-radius-control)] border border-(--sp-hairline) bg-(--sp-surface-card) p-3">
        <summary className="cursor-pointer select-none font-display text-xs font-semibold text-(--sp-ink-1)">
          Subtítulos · opcional
        </summary>
        <div className="mt-3">
          <StreamSubtitlesPanel
            jobId={job.id}
            kind="shorts"
            video={subtitlesVideo}
            stretches={stretches}
            disabled={busy}
            renderKey={renderKey}
            onStale={onSubtitlesStale}
          />
        </div>
      </details>
        </div>
      </details>
    </>
  );
}
