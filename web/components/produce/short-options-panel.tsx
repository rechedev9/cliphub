'use client';

import { useState, type ReactNode } from 'react';
import { exclusiveBanner, type BrandKit } from '@/lib/brand-kit';
import type { EditConfig } from '@/lib/api/types';
import { currentEdition } from '@/lib/edition-routes';
import {
  affiliateSummary,
  brandSummary,
  cardsSummary,
  coverSummary,
  effectsSummary,
  overlaysSummary,
  textsSummary,
  type ShortOptionBlocks,
  type ShortOptionId,
} from '@/lib/produce/option-summaries';
import { preRollOf, withPreRoll } from '@/lib/produce/pre-roll';
import { editSubtitles, subtitlesSummary, withSubtitles, type PhraseScope } from '@/lib/produce/subtitles';
import type { OptionsPanelState } from '@/hooks/use-options-panel';
import { OptionRow, OptionsPanel } from '@/components/ds/options-panel';
import { SegmentedControl } from '@/components/ds/segmented-control';
import { AffiliateBannerOptions } from '@/components/clips/affiliate-banner-options';
import { BrandKitOptions } from '@/components/clips/brand-kit-options';
import { CardOptions, CoverOptions } from '@/components/clips/card-options';
import { EffectsOptions } from '@/components/clips/effects-options';
import { OverlayOptions } from '@/components/clips/overlay-options';
import { TextOptions } from '@/components/clips/text-options';
import { ChannelStyleActions } from './channel-style-bar';
import { MusicOptions, type MusicOptionsProps } from './music-options';
import { ShortPlaysOption, type ShortPlaysOptionProps } from './short-plays-option';
import { ShortStyleOption, type ShortStyleOptionProps } from './short-style-option';
import { PreRollPicker } from './summary-options';
import { SubtitleOptions } from './subtitles-panel';
import { useJobSubtitles } from './use-job-subtitles';
import { VideoKindOption, type VideoKindChoice } from './video-kind-option';

const VOICES_LABEL = 'Comms del equipo';

export type ShortOptionsPanelProps = {
  panel: OptionsPanelState<ShortOptionId>;
  status: ReactNode;
  jobId: string;
  landscape: boolean;
  multiPov: boolean;
  blocks: ShortOptionBlocks;
  edit: EditConfig;
  sentEdit: EditConfig;
  onEdit: (next: EditConfig) => void;
  disabled: boolean;
  limits: { verticalHud: boolean; radar: boolean };
  plays: ShortPlaysOptionProps;
  playsDetail: ReactNode;
  scope: PhraseScope;
  autoShorts: ReactNode;
  onDeathReel: (deathReel: boolean) => void;
  style: ShortStyleOptionProps;
  styleLabel: string;
  videoKind?: VideoKindChoice | undefined;
  savedStyle: { exists: boolean; saving: boolean; onApply: () => void; onSave: () => void };
  music: MusicOptionsProps;
};

export function ShortOptionsPanel({
  panel,
  status,
  jobId,
  landscape,
  multiPov,
  blocks,
  edit,
  sentEdit,
  onEdit,
  disabled,
  limits,
  plays,
  playsDetail,
  scope,
  autoShorts,
  onDeathReel,
  style,
  styleLabel,
  videoKind,
  savedStyle,
  music,
}: ShortOptionsPanelProps): ReactNode {
  const brandDraft = useState<BrandKit | null>(null);
  const choice = editSubtitles(edit);
  const subtitles = useJobSubtitles({
    jobId,
    voices: edit.voiceComms,
    voicesLabel: VOICES_LABEL,
    enabled: choice.enabled,
  });
  const batch = edit.separateShorts === true;
  const preRoll = preRollOf(edit);
  const deathReel = edit.deathReel === true;
  const section = { value: edit, disabled, onChange: (next: EditConfig) => onEdit(exclusiveBanner(edit, next)) };
  const row = (id: ShortOptionId) => ({
    unavailable: blocks[id],
    open: panel.row === id,
    onOpenChange: (open: boolean) => panel.setRow(open ? id : null),
  });

  return (
    <OptionsPanel open={panel.open} onOpenChange={panel.setOpen} status={status}>
      {videoKind ? <VideoKindOption choice={videoKind} disabled={disabled} {...row('kind')} /> : null}
      <OptionRow label="Jugadas" detail={playsDetail} {...row('plays')}>
        <ShortPlaysOption {...plays} />
      </OptionRow>
      {landscape ? null : (
        <>
          <OptionRow label="Contenido" detail={deathReel ? 'Muertes' : 'Kills'} {...row('source')}>
            <SegmentedControl
              aria-label="Contenido del Short"
              value={deathReel ? 'deaths' : 'kills'}
              onValueChange={(next) => onDeathReel(next === 'deaths')}
              options={[
                { value: 'kills', label: 'Kills', disabled },
                { value: 'deaths', label: 'Muertes', disabled },
              ]}
              className="w-fit"
            />
          </OptionRow>
          <OptionRow label="Entrega" detail={batch ? 'Lote de Shorts' : 'Un Short'} {...row('delivery')}>
            <div className="flex flex-wrap items-center gap-2.5">
              <SegmentedControl
                aria-label="Entrega del vídeo"
                value={batch ? 'batch' : 'single'}
                onValueChange={(mode) => onEdit({ ...edit, separateShorts: mode === 'batch' })}
                options={[
                  { value: 'single', label: 'Un Short', disabled },
                  { value: 'batch', label: 'Lote de Shorts', disabled },
                ]}
              />
              {autoShorts}
            </div>
            <p className="text-xs text-(--sp-ink-2)">
              {batch ? 'Un vídeo por jugada en una sola sesión de CS2.' : 'Todas las jugadas elegidas en un vídeo.'}
            </p>
          </OptionRow>
        </>
      )}
      <OptionRow label="Estilo" detail={styleLabel} {...row('style')}>
        <ShortStyleOption {...style} />
      </OptionRow>
      {landscape || currentEdition() !== 'desktop' ? null : (
        <OptionRow
          label="Mi estilo"
          detail={savedStyle.exists ? 'Guardado en este PC' : 'Aún no has guardado ninguno'}
          {...row('saved-style')}
        >
          <ChannelStyleActions
            hasStyle={savedStyle.exists}
            disabled={disabled}
            saving={savedStyle.saving}
            onApply={savedStyle.onApply}
            onSave={savedStyle.onSave}
          />
        </OptionRow>
      )}
      <OptionRow label="Antes de cada kill" detail={`${preRoll} s`} {...row('pre-roll')}>
        <PreRollPicker value={preRoll} disabled={disabled} onChange={(seconds) => onEdit(withPreRoll(edit, seconds))} />
      </OptionRow>
      <OptionRow
        label="Música"
        detail={music.songTitle === null ? 'Sin música' : `${music.songTitle} · ${music.musicVolume} %`}
        {...row('music')}
      >
        <MusicOptions {...music} />
      </OptionRow>
      <OptionRow label="Efectos y transiciones" detail={effectsSummary(sentEdit)} {...row('effects')}>
        <EffectsOptions {...section} />
      </OptionRow>
      <OptionRow label="Textos" detail={textsSummary(sentEdit)} {...row('texts')}>
        <TextOptions {...section} killCounter={!multiPov} />
      </OptionRow>
      <OptionRow label="Sobre la jugada" detail={overlaysSummary(sentEdit)} {...row('overlays')}>
        <OverlayOptions {...section} verticalHud={limits.verticalHud} radar={limits.radar} />
      </OptionRow>
      {landscape ? null : (
        <OptionRow label="Cartas" detail={cardsSummary(sentEdit)} {...row('cards')}>
          <CardOptions {...section} jobId={jobId} />
        </OptionRow>
      )}
      <OptionRow label="Portada" detail={coverSummary(sentEdit)} {...row('cover')}>
        <CoverOptions {...section} />
      </OptionRow>
      <OptionRow label="Kit de marca" detail={brandSummary(sentEdit)} {...row('brand')}>
        <BrandKitOptions {...section} draftState={brandDraft} />
      </OptionRow>
      <OptionRow label="Banner afiliado" detail={affiliateSummary(sentEdit)} {...row('affiliate')}>
        <AffiliateBannerOptions {...section} />
      </OptionRow>
      <OptionRow label="Subtítulos" detail={subtitlesSummary(choice, edit.voiceComms)} {...row('subtitles')}>
        <SubtitleOptions
          source={subtitles}
          scope={scope}
          voices={edit.voiceComms}
          voicesLabel={VOICES_LABEL}
          value={choice}
          onChange={(next) => onEdit(withSubtitles(edit, next))}
          onVoicesChange={landscape ? undefined : (voiceComms) => onEdit({ ...edit, voiceComms })}
          disabled={disabled}
        />
      </OptionRow>
    </OptionsPanel>
  );
}
