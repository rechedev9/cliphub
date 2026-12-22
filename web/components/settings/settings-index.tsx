'use client';

import { useEffect, useState, type ReactNode } from 'react';
import { Activity, BarChart2, Bot, ChevronDown, HardDrive, Info, Languages, Mic, Radar, RefreshCw, ShieldCheck, Video } from 'lucide-react';
import type { CaptureStatus } from '@/lib/api/types';
import { VOICE_SETTINGS_ANCHOR } from '@/lib/nav-groups';
import { BRAND_NAME, PRODUCT_NAME } from '@/lib/product-name';
import { useYouTubeStatus } from '@/lib/studio-query/use-publications';
import { useAutopilotSettings } from '@/lib/studio-query/use-autopilot';
import { useCaptureReadiness, useVoicePlugin, useSteamAccount, useDesktopAssistantAccess } from '@/lib/studio-query/use-settings';
import { useStudioActivity } from '@/components/providers/studio-activity-provider';
import { Badge } from '@/components/ds/badge';
import { Button } from '@/components/ds/button';
import { SettingsLayout, type SettingsNavItem } from '@/components/ds/settings-layout';
import { Surface } from '@/components/ds/surface';
import { AssistantSettings } from './assistant-settings';
import { AutopilotSettings } from './autopilot-settings';
import { DataFolderSettings } from './data-folder-settings';
import { SettingsSection } from './settings-section';
import { SteamAccount } from './steam-account';
import { LanguageSettings } from './language-settings';
import { StudioInfo } from './studio-info';
import { TeamSpeakSettings } from './teamspeak-settings';
import { TelemetrySettings } from './telemetry-settings';
import { YouTubeAccount } from './youtube-account';

export type SettingsIndexEntry = { id: string; label: string };

const DESKTOP_SECTION_IDS = [
  'capture',
  'language',
  'autopilot',
  'steam',
  'youtube',
  VOICE_SETTINGS_ANCHOR,
  'assistants',
  'data-folder',
  'telemetry-settings',
  'studio',
] as const;

type DesktopSectionId = (typeof DESKTOP_SECTION_IDS)[number];

const HASH_TO_SECTION: Record<string, DesktopSectionId> = {
  capture: 'capture',
  language: 'language',
  autopilot: 'autopilot',
  steam: 'steam',
  youtube: 'youtube',
  [VOICE_SETTINGS_ANCHOR]: VOICE_SETTINGS_ANCHOR,
  assistants: 'assistants',
  'data-folder': 'data-folder',
  'telemetry-settings': 'telemetry-settings',
  'telemetry-settings-title': 'telemetry-settings',
  studio: 'studio',
  playback: 'studio',
};

const TOOL_GUIDE: ReadonlyArray<{ name: string; label: string; help: string; example: string }> = [
  {
    name: 'ZV_RECORDER_PATH',
    label: `Grabador ${BRAND_NAME}`,
    help: `Viene incluido en ${PRODUCT_NAME} para Windows. Si falta, reinstala la aplicación.`,
    example: 'C:\\...\\bin\\zv-recorder.exe',
  },
  {
    name: 'ZV_HLAE_PATH',
    label: 'HLAE',
    help: `Permite a ${BRAND_NAME} grabar CS2 y se prepara en el primer arranque. Si falta, reinstala la aplicación.`,
    example: 'C:\\HLAE\\HLAE.exe',
  },
  {
    name: 'ZV_CS2_PATH',
    label: 'CS2',
    help: `Instala Counter-Strike 2 desde Steam en este PC y vuelve a abrir ${BRAND_NAME}.`,
    example: 'C:\\Program Files (x86)\\Steam\\steamapps\\common\\Counter-Strike Global Offensive\\game\\bin\\win64\\cs2.exe',
  },
];

const CAPTURE_STATUS_BADGE: Record<CaptureStatus, { text: string; tone: 'success' | 'warning' | 'danger' }> = {
  ready: { text: 'Listo para grabar', tone: 'success' },
  warning: { text: 'Revisa rutas', tone: 'warning' },
  unconfigured: { text: 'Sin configurar', tone: 'warning' },
  offline: { text: 'Studio sin conexión', tone: 'danger' },
};

function resolveHashSection(): DesktopSectionId {
  if (typeof window === 'undefined') return 'capture';
  const raw = decodeURIComponent(window.location.hash.replace(/^#/, ''));
  return HASH_TO_SECTION[raw] ?? 'capture';
}

export function SettingsIndex({ entries: _entries }: { entries?: readonly SettingsIndexEntry[] }): ReactNode {
  return null;
}

export function DesktopSettings(): ReactNode {
  const [activeId, setActiveId] = useState<DesktopSectionId>('capture');
  const activity = useStudioActivity();

  useEffect(() => {
    const syncFromHash = (): void => {
      setActiveId(resolveHashSection());
    };
    syncFromHash();
    window.addEventListener('hashchange', syncFromHash);
    return () => {
      window.removeEventListener('hashchange', syncFromHash);
    };
  }, []);

  const selectSection = (id: string): void => {
    const next = HASH_TO_SECTION[id] ?? 'capture';
    setActiveId(next);
    if (typeof window !== 'undefined') {
      window.history.replaceState(null, '', `#${next}`);
    }
  };

  let readinessTone: 'success' | 'warning' | 'danger' | 'neutral' = 'neutral';
  if (activity.readinessStatus === 'ready') {
    readinessTone = 'success';
  } else if (activity.readinessStatus === 'warning') {
    readinessTone = 'warning';
  } else if (activity.readinessStatus === 'offline' || activity.readinessStatus === 'unconfigured') {
    readinessTone = 'danger';
  }

  const steam = useSteamAccount().data;
  const youtube = useYouTubeStatus().data;
  const autopilot = useAutopilotSettings().data;
  const voice = useVoicePlugin().data;
  const assistant = useDesktopAssistantAccess().data;
  const status = (active: boolean | undefined, { yes, no }: { yes: string; no: string }) => {
    const label = active ? yes : no;
    if (active === undefined) return null;
    return <span role="img" aria-label={label} title={label} className={`size-2 shrink-0 rounded-full ${dotClass(active ? 'success' : 'neutral')}`} />;
  };
  const nav: readonly SettingsNavItem[] = [
    {
      id: 'capture',
      label: 'Captura y CS2',
      icon: <Video aria-hidden />,
      badge: <span aria-hidden className={`size-2 shrink-0 rounded-full ${dotClass(readinessTone)}`} />,
    },
    { id: 'language', label: 'Idioma', icon: <Languages aria-hidden /> },
    { id: 'autopilot', label: 'Piloto automático', icon: <Radar aria-hidden />, badge: status(autopilot?.enabled, { yes: 'Activo', no: 'Pausado' }) },
    { id: 'steam', label: 'Cuenta Steam', icon: <ShieldCheck aria-hidden />, badge: status(steam?.kind === 'ok' ? steam.account.historyConfigured : undefined, { yes: 'Conectada', no: 'Sin conectar' }) },
    { id: 'youtube', label: 'YouTube', icon: <BarChart2 aria-hidden />, badge: status(youtube?.connected, { yes: 'Conectado', no: 'Sin conectar' }) },
    { id: VOICE_SETTINGS_ANCHOR, label: 'TeamSpeak y voz', icon: <Mic aria-hidden />, badge: status(voice && voice.game_state === 'installed', { yes: 'Listo', no: 'Sin configurar' }) },
    { id: 'assistants', label: 'Asistente IA', icon: <Bot aria-hidden />, badge: status(assistant?.enabled, { yes: 'Activo', no: 'Desactivado' }) },
    { id: 'data-folder', label: 'Carpeta de datos', icon: <HardDrive aria-hidden /> },
    { id: 'telemetry-settings', label: 'Telemetría', icon: <Activity aria-hidden /> },
    { id: 'studio', label: 'Actualizaciones e info', icon: <Info aria-hidden /> },
  ];

  let panel: ReactNode;
  switch (activeId) {
    case 'capture':
      panel = <DesktopCaptureSettings />;
      break;
    case 'language':
      panel = <LanguageSettings />;
      break;
    case 'autopilot':
      panel = <AutopilotSettings />;
      break;
    case 'steam':
      panel = <SteamAccount />;
      break;
    case 'youtube':
      panel = <YouTubeAccount />;
      break;
    case VOICE_SETTINGS_ANCHOR:
      panel = <TeamSpeakSettings />;
      break;
    case 'assistants':
      panel = <AssistantSettings />;
      break;
    case 'data-folder':
      panel = <DataFolderSettings />;
      break;
    case 'telemetry-settings':
      panel = <TelemetrySettings />;
      break;
    case 'studio':
      panel = <StudioInfo />;
      break;
  }

  return (
    <SettingsLayout
      title="Ajustes"
      description={`Configura la captura local, integraciones y diagnósticos de ${PRODUCT_NAME}.`}
      nav={nav}
      activeId={activeId}
      onSelect={selectSection}
    >
      {panel}
    </SettingsLayout>
  );
}

function dotClass(tone: 'success' | 'warning' | 'danger' | 'neutral'): string {
  if (tone === 'success') return 'bg-(--sp-success)';
  if (tone === 'warning') return 'bg-(--sp-warning)';
  if (tone === 'danger') return 'bg-(--sp-danger)';
  return 'bg-(--sp-ink-3)';
}

function DesktopCaptureSettings(): ReactNode {
  const activity = useStudioActivity();
  const readinessQuery = useCaptureReadiness();
  const data = readinessQuery.data ?? activity.readiness;
  const status: CaptureStatus = data?.status ?? 'offline';
  const recording = activity.recordingJob;
  const toolState = new Map((data?.tools ?? []).map((tool) => [tool.name, tool]));

  let statusBadge: ReactNode;
  if (recording !== null) {
    statusBadge = (
      <Badge tone="brand" dot pulse>
        Grabando · {recording.title}
      </Badge>
    );
  } else if (data === null && readinessQuery.isLoading) {
    statusBadge = <Badge tone="neutral">Comprobando…</Badge>;
  } else {
    const meta = CAPTURE_STATUS_BADGE[status];
    statusBadge = (
      <Badge tone={meta.tone} dot>
        {meta.text}
      </Badge>
    );
  }

  const refresh = async (): Promise<void> => {
    await Promise.all([readinessQuery.refetch(), activity.refresh()]);
  };

  return (
    <SettingsSection
      id="capture"
      title="Captura y CS2"
      description="CS2, HLAE y el grabador en este PC. Hacen falta para grabar Shorts y demos completas; los clips de stream no los necesitan."
      status={statusBadge}
    >
      {status === 'offline' && data !== null ? (
        <p role="status" className="text-xs text-(--sp-warning)">
          No se pudo comprobar este PC. Abre {PRODUCT_NAME} y pulsa «Volver a comprobar».
        </p>
      ) : null}

      <div className="flex flex-col gap-2.5">
        {TOOL_GUIDE.map((tool) => {
          const state = toolState.get(tool.name);
          const found = Boolean(state?.accessible);
          const configured = Boolean(state?.configured);
          let badgeTone: 'success' | 'warning' | 'danger' = 'danger';
          let badgeLabel = 'No encontrado';
          if (found) {
            badgeTone = 'success';
            badgeLabel = state?.source === 'env' ? 'Configurado' : 'Detectado';
          } else if (configured) {
            badgeTone = 'warning';
            badgeLabel = 'Falta';
          }
          return (
            <Surface key={tool.name} level="z1" radius="card" className="flex flex-col gap-1.5 px-4 py-3">
              <div className="flex items-center justify-between gap-3">
                <span className="text-[13px] font-semibold text-(--sp-ink-1)">{tool.label}</span>
                <Badge tone={badgeTone}>{badgeLabel}</Badge>
              </div>
              <p className="text-xs leading-relaxed text-(--sp-ink-2)">
                {found ? 'Listo para usar.' : tool.help}
              </p>
            </Surface>
          );
        })}
      </div>

      <details className="group border-t border-(--sp-hairline) pt-3 text-xs text-(--sp-ink-2)">
        <summary className="flex cursor-pointer list-none items-center justify-between py-1 font-medium text-(--sp-ink-1)">
          <span>Rutas personalizadas · configuración avanzada</span>
          <ChevronDown className="size-3.5 text-(--sp-ink-3) transition-transform group-open:rotate-180" />
        </summary>
        <p className="py-1.5 text-(--sp-ink-2)">
          Si una herramienta está en otra carpeta, configura su variable de entorno y reinicia el servicio local.
        </p>
        <dl className="flex flex-col gap-2 pt-1">
          {TOOL_GUIDE.map((tool) => (
            <div key={tool.name}>
              <dt className="font-mono text-xs text-(--sp-ink-1)">{tool.name}</dt>
              <dd className="break-all font-mono text-xs text-(--sp-ink-3)">{tool.example}</dd>
            </div>
          ))}
        </dl>
      </details>

      <div>
        <Button
          type="button"
          variant="secondary"
          size="sm"
          loading={readinessQuery.isFetching}
          loadingText="Comprobando…"
          onClick={() => void refresh()}
        >
          <RefreshCw aria-hidden className="size-3.5" />
          Volver a comprobar
        </Button>
      </div>
    </SettingsSection>
  );
}
