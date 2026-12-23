'use client';

import { useRef, useState, type ReactNode } from 'react';
import Link from 'next/link';
import { ChevronDown, ChevronLeft, FileUp, Link2, Search, Gamepad2 } from 'lucide-react';
import { FACEIT_PLAYERS_HREF, type ProduceFormat } from '@/lib/clips/routes';
import { cn } from '@/lib/utils';
import { DEMO_FILE_ACCEPT } from '@/hooks/use-demo-intake';
import { DemoSourceHelp } from '@/components/onboarding/demo-source-help';
import { RecentSteamMatches } from '@/components/onboarding/recent-matches';
import { ShareCodeDoor } from '@/components/onboarding/share-code-door';
import { DemoUrlDoor } from '@/components/produce/demo-url-door';
import { Button, DS_FOCUS_RING } from '@/components/ds/button';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ds/dialog';

export const IMPORT_PANEL = { ways: 'ways', steam: 'steam', url: 'url' } as const;
export type ImportPanel = (typeof IMPORT_PANEL)[keyof typeof IMPORT_PANEL];

const TILE_CLASS = cn(
  'flex min-h-32 flex-col items-center justify-center gap-2 rounded-[var(--sp-radius-card)] border px-4 py-5 text-center',
  'transition-[background-color,border-color] duration-150 ease-out disabled:cursor-wait disabled:opacity-60',
  DS_FOCUS_RING,
);
const PLAIN_TILE = 'border-(--sp-hairline-strong) bg-(--sp-surface-card) text-(--sp-ink-1) hover:border-white/30 hover:bg-(--sp-surface-elevated)';
const PRIMARY_TILE = 'border-transparent bg-(--sp-cta-bg) text-(--sp-cta-fg) hover:bg-(--sp-cta-bg)/90';

function TileText({ icon, title, detail, muted }: { icon: ReactNode; title: string; detail: string; muted: string }): ReactNode {
  return (
    <>
      <span aria-hidden className="[&_svg]:size-7">
        {icon}
      </span>
      <span className="text-[15px] font-semibold">{title}</span>
      <span className={cn('text-xs', muted)}>{detail}</span>
    </>
  );
}

export function ImportWays({
  extracting,
  onFiles,
  onPanel,
}: {
  extracting: boolean;
  onFiles: (files: FileList | null) => void;
  onPanel: (panel: ImportPanel) => void;
}): ReactNode {
  const input = useRef<HTMLInputElement>(null);
  return (
    <div className="grid grid-cols-2 gap-3.5 lg:grid-cols-4">
      <input
        ref={input}
        type="file"
        multiple
        accept={DEMO_FILE_ACCEPT}
        aria-label="Elegir demos de CS2"
        className="hidden"
        onClick={(event) => {
          event.currentTarget.value = '';
        }}
        onChange={(event) => onFiles(event.target.files)}
      />
      <button type="button" className={cn(TILE_CLASS, PRIMARY_TILE)} disabled={extracting} onClick={() => input.current?.click()}>
        <TileText
          icon={<FileUp />}
          title={extracting ? 'Extrayendo archivo…' : 'Elegir archivo'}
          detail=".dem, .dem.zst, .zip o .rar"
          muted="opacity-70"
        />
      </button>
      <button type="button" className={cn(TILE_CLASS, PLAIN_TILE)} onClick={() => onPanel(IMPORT_PANEL.steam)}>
        <TileText icon={<Gamepad2 />} title="Steam" detail="Código de partida o recientes" muted="text-(--sp-ink-2)" />
      </button>
      <Link href={FACEIT_PLAYERS_HREF} className={cn(TILE_CLASS, PLAIN_TILE)}>
        <TileText icon={<Search />} title="FACEIT" detail="Busca por jugador" muted="text-(--sp-ink-2)" />
      </Link>
      <button type="button" className={cn(TILE_CLASS, PLAIN_TILE)} onClick={() => onPanel(IMPORT_PANEL.url)}>
        <TileText icon={<Link2 />} title="Enlace" detail="Descarga directa de la demo" muted="text-(--sp-ink-2)" />
      </button>
    </div>
  );
}

function focusField(node: HTMLElement | null): void {
  node?.querySelector('input')?.focus();
}

export function SourceHelp({
  extracting,
  onFiles,
  onPanel,
}: {
  extracting: boolean;
  onFiles: (files: FileList | null) => void;
  onPanel: (panel: ImportPanel) => void;
}): ReactNode {
  return (
    <details className="group/source">
      <summary
        className={cn(
          'flex min-h-8 w-fit cursor-pointer list-none items-center gap-1.5 rounded-[var(--sp-radius-control)] px-1 text-xs font-medium text-(--sp-ink-2) hover:text-(--sp-ink-1) [&::-webkit-details-marker]:hidden',
          DS_FOCUS_RING,
        )}
      >
        ¿Dónde consigo una demo?
        <ChevronDown aria-hidden className="size-3.5 shrink-0 transition-transform group-open/source:rotate-180" />
      </summary>
      <div className="mt-2">
        <DemoSourceHelp extracting={extracting} onFiles={onFiles} onSteam={() => onPanel(IMPORT_PANEL.steam)} />
      </div>
    </details>
  );
}

export function AddMatchDialog({
  format,
  panel,
  extracting,
  error,
  onPanel,
  onFiles,
}: {
  format: ProduceFormat;
  panel: ImportPanel | null;
  extracting: boolean;
  error: string | null;
  onPanel: (panel: ImportPanel | null) => void;
  onFiles: (files: FileList | null) => void;
}): ReactNode {
  const [shown, setShown] = useState<ImportPanel>(IMPORT_PANEL.ways);
  if (panel !== null && panel !== shown) setShown(panel);
  return (
    <Dialog open={panel !== null} onOpenChange={(open) => { if (!open) onPanel(null); }}>
      <DialogContent className="max-h-[85dvh] overflow-y-auto sm:max-w-3xl" aria-describedby={undefined}>
        <DialogTitle>Añadir partida</DialogTitle>
        <DialogDescription className="sr-only">Elige cómo traer la demo.</DialogDescription>
        {shown === IMPORT_PANEL.ways ? (
          <>
            <ImportWays extracting={extracting} onFiles={onFiles} onPanel={onPanel} />
            <SourceHelp extracting={extracting} onFiles={onFiles} onPanel={onPanel} />
          </>
        ) : (
          <Button type="button" variant="ghost" size="sm" className="w-fit" onClick={() => onPanel(IMPORT_PANEL.ways)}>
            <ChevronLeft aria-hidden />
            Otras formas
          </Button>
        )}
        {shown === IMPORT_PANEL.url ? (
          <div ref={focusField}>
            <DemoUrlDoor format={format} onClose={() => onPanel(IMPORT_PANEL.ways)} />
          </div>
        ) : null}
        {shown === IMPORT_PANEL.steam ? (
          <div ref={focusField} className="@container/content flex flex-col gap-4">
            <ShareCodeDoor format={format} />
            <RecentSteamMatches format={format} />
          </div>
        ) : null}
        {error ? (
          <p role="alert" className="text-xs text-(--sp-danger)">
            {error}
          </p>
        ) : null}
      </DialogContent>
    </Dialog>
  );
}
