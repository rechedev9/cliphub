'use client';

import { useState, type ReactElement } from 'react';
import { ChevronDown, RefreshCw } from 'lucide-react';
import type { CapturePreflightReport } from '@/lib/api/capture-preflight';
import type { CaptureStatus } from '@/lib/api/types';
import { BRAND_NAME, PRODUCT_NAME } from '@/lib/product-name';
import { useCapturePreflight } from '@/lib/studio-query/use-capture-preflight';
import { cn } from '@/lib/utils';
import { useStudioActivity } from '@/components/providers/studio-activity-provider';
import { Badge } from '@/components/ds/badge';
import { Button, DS_FOCUS_RING } from '@/components/ds/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ds/dialog';
import { Surface } from '@/components/ds/surface';

const STATUS_META: Record<
  CaptureStatus,
  { label: string; text: string; dot: string; tone: string }
> = {
  ready: {
    label: 'Lista',
    text: 'CS2 + HLAE listos',
    dot: 'bg-(--sp-success)',
    tone: 'border-(--sp-hairline) text-(--sp-ink-2)',
  },
  warning: {
    label: 'Revisa rutas',
    text: 'Revisa rutas',
    dot: 'bg-(--sp-warning)',
    tone: 'border-(--sp-warning)/40 text-(--sp-warning)',
  },
  unconfigured: {
    label: 'Configurar',
    text: 'Configurar captura',
    dot: 'bg-(--sp-danger)',
    tone: 'border-(--sp-danger)/40 text-(--sp-danger)',
  },
  offline: {
    label: 'Sin conexión',
    text: 'Studio offline',
    dot: 'bg-(--sp-danger)',
    tone: 'border-(--sp-danger)/40 text-(--sp-danger)',
  },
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

const REC_TITLE_MAX = 18;

function truncate(text: string, max: number): string {
  return text.length > max ? `${text.slice(0, max - 1)}…` : text;
}

function formatGB(bytes: number): string {
  return `${(bytes / 1024 ** 3).toFixed(1)} GB`;
}

function preflightPillMeta(preflight: CapturePreflightReport): {
  readonly text: string;
  readonly label: string;
  readonly tone: string;
  readonly dot: string;
} | null {
  if (preflight.status === 'ready') return null;
  const firstCode = preflight.findings[0]?.code;
  if (preflight.status === 'blocked') {
    let text = 'Captura bloqueada';
    if (firstCode === 'cs2_running') text = 'CS2 abierto';
    else if (firstCode === 'steam_not_running') text = 'Steam cerrado';
    else if (firstCode === 'hlae_hook_missing') text = 'Falta hook HLAE';
    return {
      text,
      label: text,
      tone: 'border-(--sp-danger)/40 text-(--sp-danger)',
      dot: 'bg-(--sp-danger)',
    };
  }
  let text = 'Aviso de captura';
  if (firstCode === 'cs2_updated_since_boot') text = 'Reiniciar Studio';
  else if (firstCode === 'low_disk_space') text = 'Poco espacio';
  return {
    text,
    label: text,
    tone: 'border-(--sp-warning)/40 text-(--sp-warning)',
    dot: 'bg-(--sp-warning)',
  };
}

function encoderSummary(preflight: CapturePreflightReport): {
  readonly badge: 'success' | 'warning' | 'danger' | 'neutral';
  readonly label: string;
  readonly detail: string;
} {
  if (preflight.encoder.probing) {
    return {
      badge: 'neutral',
      label: 'Comprobando…',
      detail: 'Comprobando aceleración por hardware en segundo plano.',
    };
  }
  if (!preflight.encoder.ffmpeg_available || !preflight.encoder.ready) {
    return {
      badge: 'danger',
      label: 'No disponible',
      detail: preflight.encoder.detail ?? 'No se encontró FFmpeg para HLAE.',
    };
  }
  if (preflight.encoder.hardware_accelerated) {
    return {
      badge: 'success',
      label: 'NVENC',
      detail: 'Aceleración por hardware lista (nvenc-h264).',
    };
  }
  return {
    badge: 'success',
    label: 'x264',
    detail: 'Codificador por software listo (libx264).',
  };
}

export function DesktopCaptureReadiness({ collapsed = false }: { collapsed?: boolean }): ReactElement {
  const activity = useStudioActivity();
  const preflightQuery = useCapturePreflight();
  const [loading, setLoading] = useState(false);

  const refresh = async (): Promise<void> => {
    setLoading(true);
    try {
      await Promise.all([activity.refresh(), preflightQuery.refetch()]);
    } finally {
      setLoading(false);
    }
  };

  const data = activity.readiness;
  const preflight = preflightQuery.data ?? null;
  const status: CaptureStatus = data?.status ?? 'offline';
  const meta = STATUS_META[status];
  const recording = activity.recordingJob ?? undefined;
  const toolState = new Map((data?.tools ?? []).map((t) => [t.name, t]));

  let pillText = data === null ? 'Comprobando captura…' : meta.text;
  let label = data === null ? 'Comprobando' : meta.label;
  let pillTone = data === null ? 'border-(--sp-hairline) text-(--sp-ink-3)' : meta.tone;
  let pillDot = data === null ? 'bg-(--sp-ink-3)' : meta.dot;

  if (recording !== undefined) {
    const detail =
      recording.progress === null
        ? truncate(recording.title, REC_TITLE_MAX)
        : `R${recording.progress.done}/${recording.progress.total}`;
    pillText = `REC · ${detail}`;
    label = `Grabando ${recording.title}`;
    pillTone = 'border-(--sp-brand-pulse)/45 bg-(--sp-brand-pulse)/10 text-(--sp-ink-1)';
    pillDot = 'live-pulse bg-(--sp-brand-pulse)';
  } else if (status === 'ready' && preflight !== null) {
    const pfMeta = preflightPillMeta(preflight);
    if (pfMeta !== null) {
      pillText = pfMeta.text;
      label = pfMeta.label;
      pillTone = pfMeta.tone;
      pillDot = pfMeta.dot;
    }
  }

  return (
    <Dialog>
      <DialogTrigger asChild>
        <button
          type="button"
          aria-label={`Captura: ${label}`}
          title={`Captura: ${label}`}
          className={cn(
            'flex items-center gap-2 rounded-[var(--sp-radius-control)] border bg-(--sp-surface-card) text-left text-xs transition-colors duration-150 hover:border-(--sp-hairline-strong) hover:bg-(--sp-surface-elevated)',
            collapsed ? 'mx-auto size-9 justify-center p-0' : 'h-8 w-full px-2.5',
            pillTone,
            DS_FOCUS_RING,
          )}
        >
          <span aria-hidden className={cn('size-2 shrink-0 rounded-full', pillDot)} />
          {collapsed ? null : <span className="min-w-0 flex-1 truncate">{pillText}</span>}
        </button>
      </DialogTrigger>

      <DialogContent className="max-h-[85dvh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Requisitos de grabación</DialogTitle>
          <DialogDescription>
            Para grabar una demo necesitas {PRODUCT_NAME} en Windows y CS2 en este PC; HLAE viene incluido con Studio.
          </DialogDescription>
        </DialogHeader>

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
            let badgeLabel = 'No encontrada';
            if (found) {
              badgeTone = 'success';
              badgeLabel = state?.source === 'env' ? 'Configurada' : 'Detectada';
            } else if (configured) {
              badgeTone = 'warning';
              badgeLabel = 'Falta';
            }
            return (
              <Surface key={tool.name} level="z2" className="flex flex-col gap-1.5 p-3.5">
                <div className="flex items-center justify-between gap-3">
                  <span className="text-[13px] font-semibold text-(--sp-ink-1)">{tool.label}</span>
                  <Badge tone={badgeTone}>{badgeLabel}</Badge>
                </div>
                <p className="text-xs leading-relaxed text-(--sp-ink-2)">
                  {found ? 'Lista para usar.' : tool.help}
                </p>
              </Surface>
            );
          })}
        </div>

        {preflight !== null ? <PreflightSection preflight={preflight} /> : null}

        <p className="text-xs text-(--sp-ink-2)">
          Los clips de stream parten de un vídeo ya grabado y no necesitan CS2 ni HLAE.
        </p>

        <details className="group border-t border-(--sp-hairline) pt-2.5 text-xs text-(--sp-ink-2)">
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

        <div className="flex justify-end">
          <Button
            type="button"
            variant="secondary"
            size="sm"
            onClick={() => void refresh()}
            loading={loading}
            loadingText="Comprobando…"
          >
            <RefreshCw className="size-3.5" />
            Volver a comprobar
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

function PreflightSection({ preflight }: { readonly preflight: CapturePreflightReport }): ReactElement {
  const enc = encoderSummary(preflight);
  const cs2Version = preflight.cs2.installed_build?.patch_version ?? preflight.cs2.installed_build?.client_version;
  const cs2BuildId = preflight.cs2.installed_build?.build_id;
  let cs2Detail = 'cs2.exe cerrado y listo para capturar.';
  if (preflight.cs2.running) {
    cs2Detail = 'cs2.exe está abierto ahora; ciérralo antes de grabar.';
  } else if (preflight.cs2.updated_since_boot) {
    cs2Detail = 'CS2 se actualizó desde que abriste Studio. Reinicia Studio antes de grabar.';
  } else if (cs2Version) {
    cs2Detail = cs2BuildId ? `Versión ${cs2Version} (build ${cs2BuildId}).` : `Versión ${cs2Version}.`;
  }

  let cs2Tone: 'success' | 'warning' | 'danger' = 'success';
  let cs2Badge = 'Listo';
  if (!preflight.cs2.accessible) {
    cs2Tone = 'danger';
    cs2Badge = 'No encontrado';
  } else if (preflight.cs2.running) {
    cs2Tone = 'danger';
    cs2Badge = 'Abierto';
  } else if (preflight.cs2.updated_since_boot) {
    cs2Tone = 'warning';
    cs2Badge = 'Actualizado';
  }

  let hlaeHookTone: 'success' | 'danger' = preflight.hlae.hook_dll_present ? 'success' : 'danger';
  let hlaeHookBadge = preflight.hlae.hook_dll_present ? 'Listo' : 'Falta hook';
  const hlaeLabel = preflight.hlae.version ? `HLAE ${preflight.hlae.version}` : 'Hook de HLAE';
  const hlaeDetail = preflight.hlae.hook_dll_present
    ? 'AfxHookSource2.dll presente.'
    : 'No se encontró AfxHookSource2.dll junto a HLAE.exe ni en x64.';

  return (
    <Surface level="z2" className="flex flex-col gap-2.5 p-3.5">
      <div className="flex items-center justify-between gap-3">
        <span className="text-[13px] font-semibold text-(--sp-ink-1)">Comprobación previa en vivo</span>
        <Badge tone={preflight.can_launch_capture ? 'success' : 'danger'}>
          {preflight.can_launch_capture ? 'Puede capturar' : 'Bloqueado'}
        </Badge>
      </div>

      <div className="flex flex-col gap-2 text-xs">
        <div className="flex items-center justify-between gap-2">
          <span className="text-(--sp-ink-2)">CS2 · {cs2Detail}</span>
          <Badge tone={cs2Tone} size="sm">
            {cs2Badge}
          </Badge>
        </div>

        {preflight.steam.supported ? (
          <div className="flex items-center justify-between gap-2">
            <span className="text-(--sp-ink-2)">
              {preflight.steam.running ? 'Steam está abierto en este PC.' : 'Steam está cerrado; ábrelo antes de capturar.'}
            </span>
            <Badge tone={preflight.steam.running ? 'success' : 'danger'} size="sm">
              {preflight.steam.running ? 'Abierto' : 'Cerrado'}
            </Badge>
          </div>
        ) : null}

        <div className="flex items-center justify-between gap-2">
          <span className="text-(--sp-ink-2)">
            {hlaeLabel} · {hlaeDetail}
          </span>
          <Badge tone={hlaeHookTone} size="sm">
            {hlaeHookBadge}
          </Badge>
        </div>

        <div className="flex items-center justify-between gap-2">
          <span className="text-(--sp-ink-2)">Codificador · {enc.detail}</span>
          <Badge tone={enc.badge} size="sm">
            {enc.label}
          </Badge>
        </div>

        {preflight.disk.known && preflight.disk.free_bytes !== undefined ? (
          <div className="flex items-center justify-between gap-2">
            <span className="text-(--sp-ink-2)">
              Disco libre: {formatGB(preflight.disk.free_bytes)} (mínimo recomendado {formatGB(preflight.disk.required_bytes)}).
            </span>
            <Badge tone={preflight.disk.low ? 'warning' : 'success'} size="sm">
              {preflight.disk.low ? 'Bajo' : 'OK'}
            </Badge>
          </div>
        ) : null}
      </div>
    </Surface>
  );
}
