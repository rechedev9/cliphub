'use client';

import { useCallback, useEffect, useState, useSyncExternalStore, type ReactElement } from 'react';
import { ChevronDown, RefreshCw } from 'lucide-react';
import { api } from '@/lib/api';
import type { CaptureReadiness as CaptureReadinessData, CaptureStatus } from '@/lib/api/types';
import {
  serverShellActivitySnapshot,
  shellActivitySnapshot,
  subscribeToShellActivity,
} from '@/lib/shell-activity';
import { BRAND_NAME, PRODUCT_NAME } from '@/lib/product-name';
import { cn } from '@/lib/utils';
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

export function DesktopCaptureReadiness({ collapsed = false }: { collapsed?: boolean }): ReactElement {
  const [data, setData] = useState<CaptureReadinessData | null>(null);
  const [loading, setLoading] = useState(false);
  const activity = useSyncExternalStore(
    subscribeToShellActivity,
    shellActivitySnapshot,
    serverShellActivitySnapshot,
  );

  const refresh = useCallback(async () => {
    setLoading(true);
    try {
      setData(await api.getCaptureReadiness());
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const status: CaptureStatus = data?.status ?? 'offline';
  const meta = STATUS_META[status];
  const recording = activity.jobs.find((job) => job.stage === 'recording');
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
