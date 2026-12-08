'use client';

import { Globe, Upload, FileJson } from 'lucide-react';
import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { CUSTOM_HUD_THEMES, customHudTheme } from '@/lib/custom-hud';
import { humanErrorText } from '@/lib/human-error';
import {
  MAX_HUD_THEME_AUTHOR,
  MAX_HUD_THEME_DESCRIPTION,
  hudPreviewUrl,
  hudStyleOf,
  hudThemeExportPayload,
  importHudTheme,
  listHudGallery,
  parseHudThemeExportJson,
  shareHudTheme,
  type CommunityHudGallery,
  type CommunityHudTheme,
  type UserHudTheme,
} from '@/lib/hud-themes';
import { Badge } from '@/components/ds/badge';
import { Button } from '@/components/ds/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ds/dialog';
import { Input } from '@/components/ds/input';
import { SafeCoverImage } from '@/components/produce/design-selector';

export function ImportHudThemeDialog({
  disabled,
  onImported,
}: {
  disabled: boolean;
  onImported: (theme: UserHudTheme) => void;
}): ReactNode {
  const id = useId();
  const fileInput = useRef<HTMLInputElement>(null);
  const [open, setOpen] = useState(false);
  const [raw, setRaw] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(): Promise<void> {
    setError(null);
    let parsed;
    try {
      parsed = parseHudThemeExportJson(raw);
    } catch (failure) {
      setError(humanErrorText({ error: failure, lead: 'El JSON del tema no es válido.' }));
      return;
    }
    setBusy(true);
    try {
      const created = await importHudTheme(parsed);
      setOpen(false);
      setRaw('');
      onImported(created);
    } catch (failure) {
      setError(humanErrorText({ error: failure, lead: 'No se pudo importar el tema.' }));
    } finally {
      setBusy(false);
    }
  }

  async function readFile(file: File): Promise<void> {
    setError(null);
    try {
      const text = await file.text();
      setRaw(text);
    } catch {
      setError('No se pudo leer el archivo seleccionado.');
    }
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (!next) setError(null);
      }}
    >
      <DialogTrigger asChild>
        <Button type="button" variant="secondary" size="sm" disabled={disabled}>
          <FileJson aria-hidden />
          Importar JSON
        </Button>
      </DialogTrigger>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Importar tema de HUD</DialogTitle>
          <DialogDescription>
            Pega el JSON de un tema exportado o carga un archivo .json para añadirlo a tus temas guardados.
          </DialogDescription>
        </DialogHeader>
        <div className="grid gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <input
              ref={fileInput}
              type="file"
              accept="application/json,.json"
              className="sr-only"
              tabIndex={-1}
              onChange={(event) => {
                const file = event.target.files?.[0];
                event.target.value = '';
                if (file) void readFile(file);
              }}
            />
            <Button type="button" variant="secondary" size="sm" disabled={busy} onClick={() => fileInput.current?.click()}>
              <Upload aria-hidden />
              Elegir archivo .json
            </Button>
          </div>
          <div className="space-y-1.5">
            <label htmlFor={`${id}-json`} className="text-xs text-(--sp-ink-2)">
              Contenido JSON
            </label>
            <textarea
              id={`${id}-json`}
              rows={7}
              value={raw}
              onChange={(event) => setRaw(event.target.value)}
              placeholder='{"schema_version":"1.0","base":"arena","name":"Mi HUD","ct":"42C9E8","t":"FFB32C","background":"101927"}'
              className="w-full min-w-0 rounded-[var(--sp-radius-control)] border border-(--sp-hairline-strong) bg-(--sp-surface-card) p-2.5 font-mono text-xs text-(--sp-ink-1) placeholder:text-(--sp-ink-3) focus-visible:border-white/45 focus-visible:outline-none"
            />
          </div>
          {error ? (
            <p role="alert" className="text-xs text-(--sp-danger)">
              {error}
            </p>
          ) : null}
        </div>
        <DialogFooter>
          <Button type="button" variant="ghost" size="sm" disabled={busy} onClick={() => setOpen(false)}>
            Cancelar
          </Button>
          <Button type="button" variant="primary" size="sm" disabled={busy || raw.trim() === ''} onClick={() => void submit()}>
            {busy ? 'Importando…' : 'Importar tema'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function CommunityHudGalleryDialog({
  disabled,
  full,
  max,
  backdrop,
  onInstalled,
}: {
  disabled: boolean;
  full: boolean;
  max: number;
  backdrop: ReactNode;
  onInstalled: (theme: UserHudTheme) => void;
}): ReactNode {
  const [open, setOpen] = useState(false);
  const [baseFilter, setBaseFilter] = useState('');
  const [query, setQuery] = useState('');
  const [loading, setLoading] = useState(false);
  const [installingId, setInstallingId] = useState<string | null>(null);
  const [gallery, setGallery] = useState<CommunityHudGallery | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    const controller = new AbortController();
    setLoading(true);
    setError(null);
    listHudGallery({
      base: baseFilter || undefined,
      query: query.trim() || undefined,
      signal: controller.signal,
    })
      .then((res) => {
        if (!controller.signal.aborted) setGallery(res);
      })
      .catch((failure: unknown) => {
        if (!controller.signal.aborted) {
          setError(humanErrorText({ error: failure, lead: 'No se pudo cargar la galería de la comunidad.' }));
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [open, baseFilter, query]);

  async function install(item: CommunityHudTheme): Promise<void> {
    setInstallingId(item.id);
    setError(null);
    try {
      const created = await importHudTheme(hudThemeExportPayload(item.base, hudStyleOf(item)));
      setOpen(false);
      onInstalled(created);
    } catch (failure) {
      setError(humanErrorText({ error: failure, lead: 'No se pudo instalar el tema.' }));
    } finally {
      setInstallingId(null);
    }
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button type="button" variant="secondary" size="sm" disabled={disabled}>
          <Globe aria-hidden />
          Galería de la comunidad
        </Button>
      </DialogTrigger>
      <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle>Galería de la comunidad</DialogTitle>
          <DialogDescription>
            Diseños curados y aprobados listos para instalar con un clic en tus temas propios.
          </DialogDescription>
        </DialogHeader>
        <div className="grid gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <Input
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Buscar por nombre o autor"
              aria-label="Buscar tema en la galería"
              className="sm:w-64"
            />
            <select
              value={baseFilter}
              onChange={(event) => setBaseFilter(event.target.value)}
              aria-label="Filtrar por diseño base"
              className="h-8 rounded-[var(--sp-radius-control)] border border-(--sp-hairline-strong) bg-(--sp-surface-card) px-2.5 text-[13px] text-(--sp-ink-1)"
            >
              <option value="">Todos los diseños</option>
              {CUSTOM_HUD_THEMES.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.name}
                </option>
              ))}
            </select>
            {full ? (
              <span className="text-xs text-(--sp-warning)">
                Ya tienes {max} temas guardados. Borra uno para instalar otro.
              </span>
            ) : null}
          </div>
          {error ? (
            <p role="alert" className="text-xs text-(--sp-danger)">
              {error}
            </p>
          ) : null}
          {loading ? (
            <p className="py-6 text-center text-xs text-(--sp-ink-2)">Cargando galería…</p>
          ) : null}
          {!loading && gallery && gallery.status === 'disabled' ? (
            <p className="rounded-[var(--sp-radius-control)] border border-(--sp-hairline) bg-(--sp-surface-card) p-4 text-xs text-(--sp-ink-2)">
              La galería de la comunidad está desactivada en esta configuración.
            </p>
          ) : null}
          {!loading && gallery && gallery.status === 'unavailable' ? (
            <p className="rounded-[var(--sp-radius-control)] border border-(--sp-hairline) bg-(--sp-surface-card) p-4 text-xs text-(--sp-ink-2)">
              No se pudo conectar con la galería de la comunidad. Comprueba tu conexión e inténtalo más tarde.
            </p>
          ) : null}
          {!loading && gallery && gallery.status === 'ok' && gallery.themes.length === 0 ? (
            <p className="rounded-[var(--sp-radius-control)] border border-(--sp-hairline) bg-(--sp-surface-card) p-4 text-xs text-(--sp-ink-2)">
              No hay temas que coincidan con el filtro actual.
            </p>
          ) : null}
          {!loading && gallery && gallery.status === 'ok' && gallery.themes.length > 0 ? (
            <div className="grid gap-3 sm:grid-cols-2">
              {gallery.themes.map((item) => {
                const baseLabel = customHudTheme(item.base)?.name ?? item.base;
                const installing = installingId === item.id;
                return (
                  <div
                    key={item.id}
                    className="flex flex-col gap-2.5 rounded-[var(--sp-radius-card)] border border-(--sp-hairline) bg-(--sp-surface-card) p-3"
                  >
                    <div className="relative isolate aspect-video w-full overflow-hidden rounded-[var(--sp-radius-control)] bg-(--sp-canvas)">
                      {backdrop}
                      <SafeCoverImage
                        src={hudPreviewUrl({ base: item.base, style: hudStyleOf(item) })}
                        className="absolute inset-0 object-contain"
                      />
                    </div>
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="truncate text-sm font-semibold text-(--sp-ink-1)">{item.name}</p>
                        <p className="truncate text-xs text-(--sp-ink-3)">
                          Base {baseLabel}{item.author ? ` · Por ${item.author}` : ''}
                        </p>
                      </div>
                      <Badge tone={item.status === 'curated' ? 'brand' : 'neutral'}>
                        {item.status === 'curated' ? 'Curado' : 'Comunidad'}
                      </Badge>
                    </div>
                    {item.description ? (
                      <p className="line-clamp-2 text-xs text-(--sp-ink-2)">{item.description}</p>
                    ) : null}
                    <div className="mt-auto flex items-center justify-between gap-2 pt-1">
                      <div className="flex items-center gap-1.5">
                        {[item.ct, item.t, item.background].map((hex, index) => (
                          <span
                            key={`${item.id}-${index}`}
                            title={`#${hex}`}
                            className="size-4 rounded-full border border-white/20"
                            style={{ backgroundColor: `#${hex}` }}
                          />
                        ))}
                      </div>
                      <Button
                        type="button"
                        variant="primary"
                        size="sm"
                        disabled={full || installingId !== null}
                        onClick={() => void install(item)}
                      >
                        {installing ? 'Instalando…' : 'Usar tema'}
                      </Button>
                    </div>
                  </div>
                );
              })}
            </div>
          ) : null}
        </div>
      </DialogContent>
    </Dialog>
  );
}

export function ShareHudThemeDialog({
  theme,
  disabled,
  dirty,
  onShared,
}: {
  theme: UserHudTheme;
  disabled: boolean;
  dirty: boolean;
  onShared: (submitted: CommunityHudTheme) => void;
}): ReactNode {
  const id = useId();
  const [open, setOpen] = useState(false);
  const [author, setAuthor] = useState('');
  const [description, setDescription] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(): Promise<void> {
    setBusy(true);
    setError(null);
    try {
      const submitted = await shareHudTheme(theme.id, {
        author: author.trim(),
        description: description.trim(),
      });
      setOpen(false);
      onShared(submitted);
    } catch (failure) {
      setError(humanErrorText({ error: failure, lead: 'No se pudo enviar el tema a la galería.' }));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (!next) setError(null);
      }}
    >
      <DialogTrigger asChild>
        <Button type="button" variant="secondary" size="sm" disabled={disabled || dirty}>
          <Globe aria-hidden />
          Enviar a la galería
        </Button>
      </DialogTrigger>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Enviar {theme.name} a la galería</DialogTitle>
          <DialogDescription>
            Tu tema pasará a revisión antes de publicarse en la galería de la comunidad.
          </DialogDescription>
        </DialogHeader>
        <div className="grid gap-3">
          <div className="space-y-1.5">
            <label htmlFor={`${id}-author`} className="text-xs text-(--sp-ink-2)">
              Tu nombre o alias (opcional)
            </label>
            <Input
              id={`${id}-author`}
              value={author}
              maxLength={MAX_HUD_THEME_AUTHOR}
              placeholder="Ej. Tu nick"
              onChange={(event) => setAuthor(event.target.value)}
            />
          </div>
          <div className="space-y-1.5">
            <label htmlFor={`${id}-desc`} className="text-xs text-(--sp-ink-2)">
              Descripción breve (opcional)
            </label>
            <Input
              id={`${id}-desc`}
              value={description}
              maxLength={MAX_HUD_THEME_DESCRIPTION}
              placeholder="Ej. Contraste limpio para Full Demo"
              onChange={(event) => setDescription(event.target.value)}
            />
          </div>
          {error ? (
            <p role="alert" className="text-xs text-(--sp-danger)">
              {error}
            </p>
          ) : null}
        </div>
        <DialogFooter>
          <Button type="button" variant="ghost" size="sm" disabled={busy} onClick={() => setOpen(false)}>
            Cancelar
          </Button>
          <Button type="button" variant="primary" size="sm" disabled={busy} onClick={() => void submit()}>
            {busy ? 'Enviando…' : 'Enviar a revisión'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
