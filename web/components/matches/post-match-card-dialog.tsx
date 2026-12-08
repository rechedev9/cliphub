'use client';

import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { Download } from 'lucide-react';
import { currentEdition } from '@/lib/edition-routes';
import { humanErrorText } from '@/lib/human-error';
import type { OverlayLanguage } from '@/lib/overlay-language';
import { exportPlayerCardCanvasPng, renderPlayerCardToCanvas } from '@/lib/player-card-canvas';
import {
  PLAYER_CARD_SIZES,
  fetchLibraryPlayerCard,
  fetchPlayerCardInfo,
  fetchPlayerCardPngBlob,
  libraryPlayerCardPngUrl,
  playerCardPngUrl,
  playerCardPreviewUrl,
  triggerPngDownload,
  type LibraryPlayerCardData,
  type PlayerCardSize,
  type PlayerCardTemplate,
} from '@/lib/player-cards';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';

export type PostMatchCardSource =
  | { kind: 'library'; matchId: string; initialSteamId?: string | undefined }
  | {
      kind: 'job';
      jobId: string;
      initialTemplate?: string | undefined;
      initialLanguage?: OverlayLanguage | undefined;
    };

const FALLBACK_TEMPLATES: readonly PlayerCardTemplate[] = [
  { id: 'resumen', name: 'Resumen', description: 'Resumen post-partida con aperturas, utilidad, mejor ronda y kit de marca.' },
  { id: 'carta', name: 'Carta', description: 'La valoración en grande, el rol y seis estadísticas de la partida.' },
  { id: 'ficha', name: 'Ficha', description: 'La foto en grande, el nombre, el equipo y tres datos de la partida.' },
  { id: 'mvp', name: 'MVP', description: 'El resultado de la partida y la mejor estadística del jugador.' },
];

function aspectClass(size: PlayerCardSize): string {
  if (size === 'square') return 'aspect-square';
  if (size === 'portrait') return 'aspect-[9/16]';
  return 'aspect-[4/5]';
}

function safeSlug(value: string): string {
  const cleaned = value.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
  return cleaned || 'jugador';
}

function isPlayerCardSize(value: string): value is PlayerCardSize {
  return value === 'portrait' || value === 'social-4x5' || value === 'square';
}

export function PostMatchCardDialog({
  open,
  onOpenChange,
  source,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  source: PostMatchCardSource;
}): ReactNode {
  const isDesktop = currentEdition() === 'desktop';
  const [steamId, setSteamId] = useState<string>('');
  const [templateId, setTemplateId] = useState<string>('resumen');
  const [size, setSize] = useState<PlayerCardSize>('social-4x5');
  const [language, setLanguage] = useState<OverlayLanguage>('es');
  const [libraryData, setLibraryData] = useState<LibraryPlayerCardData | null>(null);
  const [jobTemplates, setJobTemplates] = useState<readonly PlayerCardTemplate[]>(FALLBACK_TEMPLATES);
  const [jobPlayerName, setJobPlayerName] = useState<string>('');
  const [loading, setLoading] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const formId = useId();

  useEffect(() => {
    if (!open) return;
    setError(null);
    if (source.kind === 'library') {
      setSteamId(source.initialSteamId ?? '');
      setTemplateId('resumen');
      setSize('social-4x5');
      setLanguage('es');
    } else {
      setSteamId('');
      setTemplateId(source.initialTemplate ?? 'resumen');
      setSize('social-4x5');
      setLanguage(source.initialLanguage ?? 'es');
    }
  }, [open, source]);

  useEffect(() => {
    if (!open) return undefined;
    const controller = new AbortController();
    setLoading(true);
    setError(null);
    if (source.kind === 'library') {
      fetchLibraryPlayerCard({
        matchId: source.matchId,
        steamId: steamId || undefined,
        templateId,
        size,
        language,
        signal: controller.signal,
      })
        .then((next) => {
          setLibraryData(next);
          if (!steamId && next.card.steamid64) setSteamId(next.card.steamid64);
        })
        .catch((failure: unknown) => {
          if (!controller.signal.aborted) {
            setError(humanErrorText({ error: failure, lead: 'No se pudo generar la tarjeta.' }));
          }
        })
        .finally(() => {
          if (!controller.signal.aborted) setLoading(false);
        });
    } else {
      fetchPlayerCardInfo(source.jobId, controller.signal)
        .then((info) => {
          if (info.templates.length > 0) setJobTemplates(info.templates);
          setJobPlayerName(info.player?.name ?? '');
          if (!info.available) setError(info.reason || 'Este trabajo no admite tarjetas de jugador.');
        })
        .catch((failure: unknown) => {
          if (!controller.signal.aborted) {
            setError(humanErrorText({ error: failure, lead: 'No se pudo cargar la tarjeta del trabajo.' }));
          }
        })
        .finally(() => {
          if (!controller.signal.aborted) setLoading(false);
        });
    }
    return () => controller.abort();
  }, [open, source, steamId, templateId, size, language]);

  useEffect(() => {
    if (!open || source.kind !== 'library' || libraryData === null || isDesktop) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    void renderPlayerCardToCanvas({
      canvas,
      card: libraryData.card,
      template: templateId,
      size,
      language,
      imageData: libraryData.image_data,
      brand: libraryData.brand,
      studioMark: libraryData.studio_mark,
    });
  }, [open, source.kind, libraryData, isDesktop, templateId, size, language]);

  async function handleDownload(): Promise<void> {
    setDownloading(true);
    setError(null);
    try {
      const playerSlug = safeSlug(source.kind === 'library' ? (libraryData?.card.name ?? '') : jobPlayerName);
      const filename = `tarjeta-${playerSlug}-${templateId}-${size}.png`;
      if (source.kind === 'job') {
        const res = await fetchPlayerCardPngBlob({
          url: playerCardPngUrl({ jobId: source.jobId, templateId, size, language }),
        });
        if (res.status === 'renderer_unavailable') {
          throw new Error('El renderizador Chromium de Studio no está disponible en este entorno.');
        }
        triggerPngDownload({ blob: res.blob, filename });
        return;
      }
      if (libraryData === null) return;
      if (isDesktop) {
        const res = await fetchPlayerCardPngBlob({
          url: libraryPlayerCardPngUrl({
            matchId: source.matchId,
            steamId: steamId || libraryData.card.steamid64,
            templateId,
            size,
            language,
          }),
        });
        if (res.status === 'ok') {
          triggerPngDownload({ blob: res.blob, filename });
          return;
        }
      }
      const blob = await exportPlayerCardCanvasPng({
        card: libraryData.card,
        template: templateId,
        size,
        language,
        imageData: libraryData.image_data,
        brand: libraryData.brand,
        studioMark: libraryData.studio_mark,
      });
      triggerPngDownload({ blob, filename });
    } catch (failure: unknown) {
      setError(humanErrorText({ error: failure, lead: 'No se pudo descargar la tarjeta PNG.' }));
    } finally {
      setDownloading(false);
    }
  }

  let templates: readonly PlayerCardTemplate[] = jobTemplates;
  if (source.kind === 'library') {
    templates = libraryData && libraryData.templates.length > 0 ? libraryData.templates : FALLBACK_TEMPLATES;
  }
  const players = source.kind === 'library' ? (libraryData?.players ?? []) : [];
  const canDownload = !loading && !downloading && (source.kind === 'library' ? libraryData !== null : error === null);
  const svgSrc =
    source.kind === 'library' && libraryData?.svg
      ? `data:image/svg+xml;charset=utf-8,${encodeURIComponent(libraryData.svg)}`
      : '';

  let previewNode: ReactNode;
  if (loading && libraryData === null && source.kind === 'library') {
    previewNode = <Skeleton className={`w-full max-w-56 ${aspectClass(size)}`} />;
  } else if (source.kind === 'job') {
    previewNode = (
      <img
        src={playerCardPreviewUrl({ jobId: source.jobId, templateId, version: 0, language })}
        alt="Vista previa de la tarjeta"
        className="max-h-72 w-auto rounded border border-border-subtle bg-surface-0 object-contain"
      />
    );
  } else if (isDesktop && svgSrc) {
    previewNode = (
      <img
        src={svgSrc}
        alt={`Tarjeta ${templateId} de ${libraryData?.card.name ?? ''}`}
        className={`max-h-72 w-auto rounded border border-border-subtle bg-surface-0 object-contain ${aspectClass(size)}`}
      />
    );
  } else {
    previewNode = (
      <canvas
        ref={canvasRef}
        aria-label={`Vista previa de tarjeta ${templateId}`}
        className={`max-h-72 w-auto rounded border border-border-subtle bg-surface-0 object-contain ${aspectClass(size)}`}
      />
    );
  }

  return (
    <Dialog open={open} onOpenChange={(next) => !downloading && onOpenChange(next)}>
      <DialogContent className="sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle>Tarjeta post-partida</DialogTitle>
          <DialogDescription>
            Elige el jugador, el diseño y el formato para descargar una imagen PNG lista para compartir.
          </DialogDescription>
        </DialogHeader>
        <div className="grid gap-5 sm:grid-cols-[minmax(0,1fr)_16rem]">
          <div className="flex flex-col gap-4">
            {source.kind === 'library' && players.length > 0 ? (
              <div className="flex flex-col gap-1.5">
                <label htmlFor={`${formId}-player`} className="text-meta text-fg-3">Jugador</label>
                <Select value={steamId} onValueChange={setSteamId} disabled={downloading}>
                  <SelectTrigger id={`${formId}-player`}>
                    <SelectValue placeholder="Selecciona un jugador" />
                  </SelectTrigger>
                  <SelectContent>
                    {players.map((p) => (
                      <SelectItem key={p.steamid64} value={p.steamid64}>
                        {p.name} ({p.kills}/{p.deaths} · {p.rating.toFixed(2)})
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            ) : null}

            <div className="flex flex-col gap-1.5">
              <span id={`${formId}-tpl`} className="text-meta text-fg-3">Plantilla</span>
              <ToggleGroup
                type="single"
                value={templateId}
                onValueChange={(next) => next && setTemplateId(next)}
                disabled={downloading}
                variant="outline"
                spacing={1.5}
                className="flex-wrap"
                aria-labelledby={`${formId}-tpl`}
              >
                {templates.map((tpl) => (
                  <ToggleGroupItem key={tpl.id} value={tpl.id} title={tpl.description}>
                    {tpl.name}
                  </ToggleGroupItem>
                ))}
              </ToggleGroup>
            </div>

            <div className="flex flex-col gap-1.5">
              <span id={`${formId}-size`} className="text-meta text-fg-3">Formato</span>
              <ToggleGroup
                type="single"
                value={size}
                onValueChange={(next) => {
                  if (isPlayerCardSize(next)) setSize(next);
                }}
                disabled={downloading}
                variant="outline"
                spacing={1.5}
                className="flex-wrap"
                aria-labelledby={`${formId}-size`}
              >
                {PLAYER_CARD_SIZES.map((entry) => (
                  <ToggleGroupItem key={entry.id} value={entry.id}>
                    {entry.label}
                  </ToggleGroupItem>
                ))}
              </ToggleGroup>
            </div>

            <div className="flex flex-col gap-1.5">
              <span id={`${formId}-lang`} className="text-meta text-fg-3">Idioma</span>
              <ToggleGroup
                type="single"
                value={language}
                onValueChange={(next) => {
                  if (next === 'es' || next === 'en') setLanguage(next);
                }}
                disabled={downloading}
                variant="outline"
                spacing={1.5}
                aria-labelledby={`${formId}-lang`}
              >
                <ToggleGroupItem value="es">Español</ToggleGroupItem>
                <ToggleGroupItem value="en">Inglés</ToggleGroupItem>
              </ToggleGroup>
            </div>

            {error ? <p role="alert" className="text-body-sm text-destructive">{error}</p> : null}
          </div>

          <div className="flex flex-col items-center justify-center rounded-lg border border-border-subtle bg-surface-2 p-3">
            {previewNode}
          </div>
        </div>
        <DialogFooter>
          <Button type="button" variant="outline" disabled={downloading} onClick={() => onOpenChange(false)}>
            Cerrar
          </Button>
          <Button type="button" disabled={!canDownload} onClick={() => void handleDownload()}>
            <Download aria-hidden />
            {downloading ? 'Generando PNG…' : 'Descargar tarjeta PNG'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
