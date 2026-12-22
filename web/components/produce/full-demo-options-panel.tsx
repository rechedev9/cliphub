'use client';

import { useState, type ReactNode } from 'react';
import type { BrandKit } from '@/lib/brand-kit';
import { currentEdition } from '@/lib/edition-routes';
import type { FullDemoDocument, FullDemoOptions, FullDemoProPlayer } from '@/lib/full-demo-plan';
import { INTRO_DESIGN_LABEL } from '@/lib/overlay-design-gallery';
import {
  FULL_DEMO_BUMPERS_TITLE,
  FULL_DEMO_CAMERA_LABEL,
  FULL_DEMO_TRUEVIEW_LABEL,
  FULL_DEMO_VOICE_LABEL,
} from '@/lib/produce/full-demo-brief';
import { FULL_DEMO_PRO_SETTINGS_LABEL } from '@/lib/produce/full-demo-pro-settings';
import { roundsSummary } from '@/lib/produce/full-demo-rounds';
import { fullDemoSubtitles, withFullDemoSubtitles } from '@/lib/produce/subtitles';
import type { CreativeBriefItem } from '@/lib/reel-brief';
import type { FullDemoHudChoice } from '@/hooks/use-full-demo-hud-choice';
import type { OptionsPanelState } from '@/hooks/use-options-panel';
import { OptionRow, OptionsPanel } from '@/components/ds/options-panel';
import type { BrandKitDraftState } from '@/components/clips/brand-kit-editor';
import { ChannelStyleActions, type ChannelStyleActionsProps } from './channel-style-bar';
import { FullDemoAudio } from './full-demo-audio';
import { FullDemoBrand } from './full-demo-brand';
import { FullDemoBumpers, type BumperProgress, type BumperProgressState } from './full-demo-bumpers';
import { FullDemoHud, FullDemoTrueView } from './full-demo-hud';
import { FullDemoOverlays } from './full-demo-overlays';
import { FullDemoProSettings } from './full-demo-pro-settings';
import { FullDemoRounds } from './full-demo-rounds';
import { FullDemoSecondCamera, type FullDemoSecondCameraProps } from './full-demo-second-camera';
import { FullDemoTransitions } from './full-demo-transitions';
import { SubtitleOptions } from './subtitles-panel';
import type { JobSubtitlesSource } from './use-job-subtitles';
import { VideoKindOption, type VideoKindChoice } from './video-kind-option';

const ROUNDS_PENDING = 'Las rondas de esta partida todavía no están listas para elegirlas.';
const SCREENS_DETAIL =
  'El diseño solo cambia el aspecto y no obliga a volver a grabar. El origen de la demo decide qué datos salen: con FACEIT, nivel y ELO.';
const SCREENS_NOTE = `Pantalla de jugadores al empezar y marcador final. ${SCREENS_DETAIL}`;
const ONE_ROUND_SCREENS_NOTE = `Pantalla de jugadores al empezar. Un vídeo de una ronda acaba con la ronda, sin marcador final. ${SCREENS_DETAIL}`;

export type FullDemoOptionId =
  | 'kind'
  | 'rounds'
  | 'hud'
  | 'trueview'
  | 'sound'
  | 'subtitles'
  | 'camera'
  | 'transitions'
  | 'bumpers'
  | 'screens'
  | 'brand'
  | 'pro'
  | 'saved-style';

type FullDemoContent = {
  map: string;
  options: FullDemoOptions;
  document: FullDemoDocument | null;
  onChange: (options: FullDemoOptions) => void;
  onAssetBusy: (busy: boolean) => void;
  uploadSignal: () => AbortSignal;
  hud: FullDemoHudChoice;
  radarAvailable: boolean;
  proPlayers: readonly FullDemoProPlayer[];
  recapRounds: readonly number[];
  orderRounds: readonly number[];
  missingFiles: boolean;
  voiceAvailability: string | null;
  subtitles: JobSubtitlesSource;
  briefItems: readonly CreativeBriefItem[];
  camera: Omit<FullDemoSecondCameraProps, 'options' | 'document' | 'onChange'>;
  savedStyle: Omit<ChannelStyleActionsProps, 'disabled'>;
};

export type FullDemoOptionsPanelProps = {
  panel: OptionsPanelState<FullDemoOptionId>;
  videoKind: VideoKindChoice;
  busy: boolean;
  status: ReactNode;
  content: FullDemoContent | null;
};

export function FullDemoOptionsPanel({ panel, videoKind, busy, status, content }: FullDemoOptionsPanelProps): ReactNode {
  const brandDraft = useState<BrandKit | null>(null);
  const uploadProgress = useState<BumperProgress>({});
  return (
    <OptionsPanel open={panel.open} onOpenChange={panel.setOpen} status={status}>
      <VideoKindOption
        choice={videoKind}
        disabled={busy && content !== null}
        open={panel.row === 'kind'}
        onOpenChange={(open) => panel.setRow(open ? 'kind' : null)}
      />
      {content ? <FullDemoRows panel={panel} busy={busy} brandDraft={brandDraft} uploadProgress={uploadProgress} {...content} /> : null}
    </OptionsPanel>
  );
}

function FullDemoRows({
  panel,
  busy,
  map,
  options,
  document,
  onChange,
  onAssetBusy,
  uploadSignal,
  hud,
  radarAvailable,
  proPlayers,
  recapRounds,
  orderRounds,
  missingFiles,
  voiceAvailability,
  subtitles,
  briefItems,
  camera,
  savedStyle,
  brandDraft,
  uploadProgress,
}: FullDemoContent & {
  panel: OptionsPanelState<FullDemoOptionId>;
  busy: boolean;
  brandDraft: BrandKitDraftState;
  uploadProgress: BumperProgressState;
}): ReactNode {
  const chosen = options.rounds ?? [];
  const brief = (label: string): string => briefItems.find((item) => item.label === label)?.value ?? '';
  const brand = options.overlays.brand;
  const brandParts = [brand?.watermark ? 'Marca de agua' : null, brand?.banner ? 'Banner de sponsor' : null].filter(
    (part) => part !== null,
  );
  const enabledTransitions = options.transitions?.enabled ?? true;
  const transitions = `${enabledTransitions ? 'Con efectos' : 'Sin efectos'}${options.hook?.enabled === true ? ', con gancho inicial' : ''}`;
  const row = (id: FullDemoOptionId) => ({
    open: panel.row === id,
    onOpenChange: (open: boolean) => panel.setRow(open ? id : null),
  });
  const body = (children: ReactNode): ReactNode => (
    <fieldset disabled={busy} className="flex min-w-0 flex-col gap-3">
      {children}
    </fieldset>
  );

  return (
    <>
      <OptionRow
        label="Rondas"
        detail={roundsSummary(chosen)}
        unavailable={recapRounds.length === 0 && chosen.length === 0 ? ROUNDS_PENDING : undefined}
        {...row('rounds')}
      >
        {body(<FullDemoRounds options={options} rounds={recapRounds} onChange={onChange} />)}
      </OptionRow>
      <OptionRow label="HUD" detail={brief('HUD')} {...row('hud')}>
        {body(
          <FullDemoHud
            map={map}
            radarAvailable={radarAvailable}
            options={options}
            hud={hud}
            onChange={onChange}
            onAssetBusy={onAssetBusy}
            uploadSignal={uploadSignal}
          />,
        )}
      </OptionRow>
      <OptionRow label={FULL_DEMO_TRUEVIEW_LABEL} detail={brief(FULL_DEMO_TRUEVIEW_LABEL)} {...row('trueview')}>
        {body(<FullDemoTrueView options={options} onChange={onChange} />)}
      </OptionRow>
      <OptionRow label="Sonido" detail={brief('Voces del equipo')} {...row('sound')}>
        {body(<FullDemoAudio options={options} voiceAvailability={voiceAvailability} onChange={onChange} />)}
      </OptionRow>
      <OptionRow label="Subtítulos" detail={brief('Subtítulos')} {...row('subtitles')}>
        {body(
          <SubtitleOptions
            source={subtitles}
            scope={{ kind: 'rounds', rounds: options.rounds ?? null }}
            voices={options.audio.voice.enabled}
            voicesLabel={FULL_DEMO_VOICE_LABEL}
            value={fullDemoSubtitles(options)}
            onChange={(next) => onChange(withFullDemoSubtitles(options, next))}
          />,
        )}
      </OptionRow>
      <OptionRow label={FULL_DEMO_CAMERA_LABEL} detail={brief(FULL_DEMO_CAMERA_LABEL)} {...row('camera')}>
        {body(<FullDemoSecondCamera options={options} document={document} onChange={onChange} {...camera} />)}
      </OptionRow>
      <OptionRow label="Entre rondas" detail={transitions} {...row('transitions')}>
        {body(<FullDemoTransitions options={options} onChange={onChange} />)}
      </OptionRow>
      <OptionRow
        label={FULL_DEMO_BUMPERS_TITLE}
        detail={missingFiles ? 'Faltan archivos' : brief(FULL_DEMO_BUMPERS_TITLE)}
        {...row('bumpers')}
      >
        {body(
          <FullDemoBumpers
            options={options}
            document={document}
            rounds={orderRounds}
            onChange={onChange}
            onAssetBusy={onAssetBusy}
            uploadSignal={uploadSignal}
            progressState={uploadProgress}
          />,
        )}
      </OptionRow>
      <OptionRow label={INTRO_DESIGN_LABEL} detail={brief(INTRO_DESIGN_LABEL)} {...row('screens')}>
        {body(
          <>
            <p className="text-xs text-(--sp-ink-2)">{options.overlays.scoreboard ? SCREENS_NOTE : ONE_ROUND_SCREENS_NOTE}</p>
            <FullDemoOverlays options={options} map={map} onChange={onChange} />
          </>,
        )}
      </OptionRow>
      <OptionRow label="Kit de marca" detail={brandParts.length > 0 ? brandParts.join(' · ') : 'Sin marca'} {...row('brand')}>
        {body(<FullDemoBrand options={options} draftState={brandDraft} onChange={onChange} />)}
      </OptionRow>
      <OptionRow label={FULL_DEMO_PRO_SETTINGS_LABEL} detail={brief(FULL_DEMO_PRO_SETTINGS_LABEL)} {...row('pro')}>
        {body(<FullDemoProSettings options={options} players={proPlayers} onChange={onChange} />)}
      </OptionRow>
      {currentEdition() !== 'desktop' ? null : (
        <OptionRow
          label="Mi estilo"
          detail={savedStyle.hasStyle ? 'Guardado en este PC' : 'Aún no has guardado ninguno'}
          {...row('saved-style')}
        >
          {body(<ChannelStyleActions {...savedStyle} />)}
        </OptionRow>
      )}
    </>
  );
}
