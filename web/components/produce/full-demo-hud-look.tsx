'use client';

import { Download } from 'lucide-react';
import { useCallback, useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { customHudTheme } from '@/lib/custom-hud';
import { humanErrorText } from '@/lib/human-error';
import { OWN_HUD_PREFIX, fullDemoHudGallery } from '@/lib/hud-gallery';
import {
  MAX_HUD_RADIUS,
  MAX_HUD_TEAM_NAME,
  MAX_HUD_THEME_NAME,
  createHudTheme,
  deleteHudTheme,
  duplicateStyle,
  exportHudTheme,
  hudColor,
  hudStyleOf,
  hudThemeFilename,
  listHudThemes,
  sameHudStyle,
  updateHudTheme,
  type HudOptions,
  type HudStyle,
  type HudTeamNames,
  type UserHudTheme,
} from '@/lib/hud-themes';
import { cn } from '@/lib/utils';
import { useLateFailure } from '@/hooks/use-late-failure';
import { Button } from '@/components/ds/button';
import { ConfirmDialog } from '@/components/ds/confirm-dialog';
import { Input } from '@/components/ds/input';
import { Slider } from '@/components/ds/slider';
import { Switch } from '@/components/ds/switch';
import { DesignSelector } from '@/components/produce/design-selector';
import { FullDemoFold, FullDemoPart } from './full-demo-fields';
import {
  CommunityHudGalleryDialog,
  ImportHudThemeDialog,
  ShareHudThemeDialog,
} from './full-demo-hud-gallery';

export function HudThemePicker({
  base,
  style,
  editingId,
  onEditingId: setEditingId,
  backdrop,
  onSelect,
}: {
  base: string;
  style?: HudStyle;
  editingId: string | null;
  onEditingId: (id: string | null) => void;
  backdrop: ReactNode;
  onSelect: (base: string, style?: HudStyle) => void;
}): ReactNode {
  const [saved, setSaved] = useState<UserHudTheme[] | null>(null);
  const themes = saved ?? [];
  const setThemes = (update: (list: UserHudTheme[]) => UserHudTheme[]): void => setSaved((list) => update(list ?? []));
  const [max, setMax] = useState(10);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ tone: 'error' | 'info'; text: string } | null>(null);
  const showFailure = useCallback((text: string) => setMessage({ tone: 'error', text }), []);
  const fail = useLateFailure(showFailure);
  const mounted = useRef(false);

  useEffect(() => {
    mounted.current = true;
    const controller = new AbortController();
    listHudThemes(controller.signal)
      .then((list) => {
        setSaved(list.themes);
        setMax(list.max);
      })
      .catch((failure: unknown) => {
        if (!controller.signal.aborted) {
          setMessage({ tone: 'error', text: humanErrorText({ error: failure, lead: 'No se pudieron leer tus temas.' }) });
        }
      });
    return () => {
      mounted.current = false;
      controller.abort();
    };
  }, []);

  const { items, editing } = fullDemoHudGallery({ base, style, themes, editingId });
  const dirty = editing !== undefined && style !== undefined && !sameHudStyle(hudStyleOf(editing), style);

  function choose(next: string): void {
    setMessage(null);
    const theme = themes.find((entry) => `${OWN_HUD_PREFIX}${entry.id}` === next);
    setEditingId(theme?.id ?? null);
    if (theme) onSelect(theme.base, hudStyleOf(theme));
    else onSelect(next);
  }

  async function run(lead: string, action: () => Promise<void>): Promise<void> {
    setBusy(true);
    setMessage(null);
    try {
      await action();
    } catch (failure) {
      fail(humanErrorText({ error: failure, lead }));
    } finally {
      setBusy(false);
    }
  }

  const duplicate = (): Promise<void> =>
    run('No se pudo duplicar el tema.', async () => {
      const created = await createHudTheme(base, duplicateStyle(base, style));
      if (!mounted.current) return;
      setThemes((list) => [...list, created]);
      setEditingId(created.id);
      onSelect(created.base, hudStyleOf(created));
      setMessage({ tone: 'info', text: 'Tema creado. Cambia sus colores y guárdalo.' });
    });

  const save = (): Promise<void> =>
    run('No se pudo guardar el tema.', async () => {
      if (!editing || !style) return;
      const saved = await updateHudTheme(editing.id, style);
      setThemes((list) => list.map((theme) => (theme.id === saved.id ? saved : theme)));
      setMessage({ tone: 'info', text: 'Tema guardado.' });
    });

  const remove = (): Promise<void> =>
    run('No se pudo borrar el tema.', async () => {
      if (!editing) return;
      await deleteHudTheme(editing.id);
      if (!mounted.current) return;
      setThemes((list) => list.filter((theme) => theme.id !== editing.id));
      setEditingId(null);
      onSelect(editing.base);
    });

  const exportTheme = (): Promise<void> =>
    run('No se pudo exportar el tema.', async () => {
      if (!editing) return;
      const exported = await exportHudTheme(editing.id);
      const serialized = `${JSON.stringify(exported, null, 2)}\n`;
      const blob = new Blob([serialized], { type: 'application/json' });
      const href = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = href;
      link.download = hudThemeFilename(exported.name);
      document.body.append(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(href);
      let copied = false;
      if (typeof navigator !== 'undefined' && navigator.clipboard !== undefined) {
        try {
          await navigator.clipboard.writeText(serialized);
          copied = true;
        } catch {
          copied = false;
        }
      }
      setMessage({
        tone: 'info',
        text: copied ? 'JSON exportado y copiado al portapapeles.' : 'JSON exportado.',
      });
    });

  function applyInstalledTheme(created: UserHudTheme, text: string): void {
    if (!mounted.current) return;
    setThemes((list) => [...list, created]);
    setEditingId(created.id);
    onSelect(created.base, hudStyleOf(created));
    setMessage({ tone: 'info', text });
  }

  const full = themes.length >= max;
  const baseName = customHudTheme(base)?.name ?? base;
  return (
    <div className="grid min-w-0 gap-2.5">
      <DesignSelector label="Diseño" items={items} shape="video" backdrop={backdrop} onSelect={choose} />
      <div className="flex min-w-0 flex-wrap items-center gap-2">
        <Button type="button" variant="secondary" size="sm" disabled={busy || full} onClick={() => void duplicate()}>
          Duplicar y editar
        </Button>
        <ImportHudThemeDialog
          disabled={busy || full}
          onImported={(created) => applyInstalledTheme(created, 'Tema importado desde JSON.')}
        />
        <CommunityHudGalleryDialog
          disabled={busy}
          full={full}
          max={max}
          backdrop={backdrop}
          onInstalled={(created) => applyInstalledTheme(created, 'Tema instalado desde la galería.')}
        />
        <span className="text-xs text-(--sp-ink-3)">
          {full ? `Tienes ${max} temas, el máximo. Borra uno para crear otro.` : `Tus temas: ${themes.length} de ${max}.`}
        </span>
      </div>
      {editing && style ? (
        <ThemeEditor
          key={editing.id}
          baseName={baseName}
          style={style}
          onChange={(next) => {
            setEditingId(editing.id);
            onSelect(editing.base, next);
          }}
        />
      ) : null}
      {style && !editing && saved !== null ? (
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <p className="text-xs text-(--sp-ink-2)">Este plan usa el tema {style.name}, que ya no está entre tus temas guardados.</p>
          <Button type="button" variant="secondary" size="sm" disabled={busy} onClick={() => onSelect(base)}>
            Volver a {baseName}
          </Button>
        </div>
      ) : null}
      {editing && style ? (
        <div className="flex min-w-0 flex-wrap gap-2">
          <Button type="button" variant="primary" size="sm" disabled={busy || !dirty} onClick={() => void save()}>
            {dirty ? 'Guardar cambios' : 'Guardado'}
          </Button>
          <Button type="button" variant="secondary" size="sm" disabled={busy} onClick={() => void exportTheme()}>
            <Download aria-hidden />
            Exportar JSON
          </Button>
          <ShareHudThemeDialog
            theme={editing}
            disabled={busy}
            dirty={dirty}
            onShared={() =>
              setMessage({
                tone: 'info',
                text: 'Tema enviado a la galería. Queda pendiente de moderación antes de publicarse.',
              })
            }
          />
          <ConfirmDialog
            title={`¿Borrar el tema ${style.name}?`}
            description="El tema desaparece de tus temas guardados. Los vídeos ya creados no cambian. No se puede deshacer."
            confirmLabel="Borrar tema"
            pendingLabel="Borrando…"
            onConfirm={remove}
            trigger={
              <Button type="button" variant="destructive" size="sm" disabled={busy}>
                Borrar tema
              </Button>
            }
          />
        </div>
      ) : null}
      {message ? (
        <p
          role={message.tone === 'error' ? 'alert' : 'status'}
          className={cn('text-xs', message.tone === 'error' ? 'text-(--sp-danger)' : 'text-(--sp-ink-2)')}
        >
          {message.text}
        </p>
      ) : null}
    </div>
  );
}

function ThemeEditor({
  baseName,
  style,
  onChange,
}: {
  baseName: string;
  style: HudStyle;
  onChange: (style: HudStyle) => void;
}): ReactNode {
  const id = useId();
  const radius = style.radius;
  const colors: readonly { key: 'ct' | 't' | 'background'; label: string }[] = [
    { key: 'ct', label: 'Color CT' },
    { key: 't', label: 'Color T' },
    { key: 'background', label: 'Fondo de las placas' },
  ];
  function withRadius(next: number | undefined): HudStyle {
    const { radius: _radius, ...rest } = style;
    return next === undefined ? rest : { ...rest, radius: next };
  }
  return (
    <FullDemoPart
      title="Tu tema"
      note={`Copia de ${baseName}. Solo cambia el dibujo del HUD: no hace falta volver a grabar.`}
    >
      <div className="grid min-w-0 gap-3">
        <div className="space-y-1.5">
          <label htmlFor={`${id}-name`} className="text-xs text-(--sp-ink-2)">
            Nombre
          </label>
          <Input
            id={`${id}-name`}
            value={style.name}
            maxLength={MAX_HUD_THEME_NAME}
            onChange={(event) => {
              const name = event.target.value;
              if (name.trim() !== '') onChange({ ...style, name });
            }}
          />
        </div>
        <div className="grid min-w-0 grid-cols-3 gap-2">
          {colors.map((color) => (
            <label key={color.key} className="flex min-w-0 flex-col gap-1.5 text-xs text-(--sp-ink-2)">
              {color.label}
              <input
                type="color"
                value={`#${style[color.key].toLowerCase()}`}
                onChange={(event) => onChange({ ...style, [color.key]: hudColor(event.target.value) })}
                className="h-9 w-full min-w-0 cursor-pointer rounded-[var(--sp-radius-control)] border border-(--sp-hairline-strong) bg-transparent"
              />
            </label>
          ))}
        </div>
        <div className="flex min-w-0 items-center justify-between gap-3 text-[13px] text-(--sp-ink-1)">
          <span>Esquinas a medida</span>
          <Switch
            checked={radius !== undefined}
            aria-label="Esquinas a medida"
            onCheckedChange={(checked) => onChange(withRadius(checked ? 6 : undefined))}
          />
        </div>
        {radius !== undefined ? (
          <div className="flex min-w-0 items-center gap-3">
            <label htmlFor={`${id}-radius`} className="w-28 shrink-0 text-xs text-(--sp-ink-2)">
              Radio <span className="font-mono text-(--sp-ink-1) tabular-nums">· {radius} px</span>
            </label>
            <Slider
              id={`${id}-radius`}
              min={0}
              max={MAX_HUD_RADIUS}
              step={1}
              value={radius}
              aria-valuetext={`${radius} px`}
              onChange={(event) => onChange(withRadius(Number(event.target.value)))}
            />
          </div>
        ) : (
          <p className="text-xs text-(--sp-ink-3)">Sin marcar, las placas mantienen la forma de {baseName}.</p>
        )}
      </div>
    </FullDemoPart>
  );
}

const SWITCHES: readonly { key: keyof HudOptions; label: string; detail: string }[] = [
  {
    key: 'compact_header',
    label: 'Cabecera compacta',
    detail: 'Quita las fichas de los diez jugadores (arriba, o en los laterales en Tournament y los diseños basados en él) y deja el marcador.',
  },
  { key: 'hide_loadout', label: 'Ocultar inventario', detail: 'Sin el arma ni la munición del jugador grabado.' },
  {
    key: 'round_win_banner',
    label: 'Mensaje de ronda ganada',
    detail: 'Al cerrar cada ronda, el equipo que la gana bajo el marcador.',
  },
  {
    key: 'win_probability',
    label: 'Probabilidad de victoria',
    detail: 'Tras el plantado, el % de victoria de cada equipo bajo el marcador, con 5 s o más de bomba y 2 o más vivos por bando.',
  },
];

export function HudCompositionSwitches({
  options,
  onOptions,
}: {
  options?: HudOptions;
  onOptions: (options: HudOptions) => void;
}): ReactNode {
  const id = useId();
  const on = SWITCHES.filter((entry) => options?.[entry.key] === true).length;
  return (
    <FullDemoFold
      title="Composición"
      value={on === 0 ? 'Como viene el diseño' : `${on} ${on === 1 ? 'cambio' : 'cambios'}`}
      note="Solo cambian el dibujo del HUD, sin volver a grabar."
    >
      {SWITCHES.map((entry) => (
        <label key={entry.key} className="flex min-w-0 cursor-pointer items-start gap-3 text-xs">
          <input
            type="checkbox"
            checked={options?.[entry.key] === true}
            aria-describedby={`${id}-${entry.key}`}
            className="mt-0.5 size-4 shrink-0 accent-(--sp-cta-bg)"
            onChange={(event) => onOptions({ ...options, [entry.key]: event.target.checked })}
          />
          <span className="min-w-0">
            <span className="block font-semibold text-(--sp-ink-1)">{entry.label}</span>
            <span id={`${id}-${entry.key}`} className="mt-0.5 block text-(--sp-ink-2)">
              {entry.detail}
            </span>
          </span>
        </label>
      ))}
    </FullDemoFold>
  );
}

export function HudTeamNameFields({
  names,
  onNames,
}: {
  names?: HudTeamNames;
  onNames: (names: HudTeamNames) => void;
}): ReactNode {
  return (
    <FullDemoPart
      title="Equipos en el marcador"
      note="Vienen de la biblioteca cuando la partida tiene equipos. Vacío, el marcador usa el nombre de la demo o CT y T."
    >
      <div className="grid min-w-0 gap-2 sm:grid-cols-2">
        <TeamNameField label="Empieza de CT" value={names?.ct_start ?? ''} onChange={(ct_start) => onNames({ ...names, ct_start })} />
        <TeamNameField label="Empieza de T" value={names?.t_start ?? ''} onChange={(t_start) => onNames({ ...names, t_start })} />
      </div>
    </FullDemoPart>
  );
}

function TeamNameField({
  label,
  value,
  onChange,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
}): ReactNode {
  const id = useId();
  const [draft, setDraft] = useState(value);
  useEffect(() => {
    setDraft((current) => (current.trim() === value ? current : value));
  }, [value]);
  return (
    <div className="min-w-0 space-y-1.5">
      <label htmlFor={id} className="text-xs text-(--sp-ink-2)">
        {label}
      </label>
      <Input
        id={id}
        value={draft}
        maxLength={MAX_HUD_TEAM_NAME}
        placeholder="Nombre del equipo"
        onChange={(event) => {
          setDraft(event.target.value);
          onChange(event.target.value.trim());
        }}
        onBlur={() => setDraft(value)}
      />
    </div>
  );
}
