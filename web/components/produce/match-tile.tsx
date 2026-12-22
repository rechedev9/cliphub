'use client';

import { useState, type ReactNode } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Ellipsis, Loader2 } from 'lucide-react';
import { DropdownMenu } from 'radix-ui';
import { toast } from 'sonner';
import type { LibraryDemo } from '@/lib/api/library';
import { flowHref, produceHref, type ProduceFormat } from '@/lib/clips/routes';
import { fullChipLabel, HUB_ROW_STAGE } from '@/lib/clips/hub';
import { deleteErrorMessage, deleteFeedbackTone } from '@/lib/delete-error';
import { matchDateLabel, prettyMapName } from '@/lib/format';
import { demoHeading } from '@/lib/library/demo-title';
import { demoDeleteLabel, demoDeletePrompt, type DemoRowGroup } from '@/lib/produce/demo-rows';
import { libraryRowTeams, type LibraryDemoRow } from '@/lib/produce/library-rows';
import { tileFailure } from '@/lib/produce/match-tiles';
import type { StudioDraftEntry } from '@/lib/studio-query/drafts';
import { cn } from '@/lib/utils';
import { MapCover } from '@/components/brand/map-cover';
import { DemoTitleEditor } from '@/components/matches/demo-title-editor';
import { crearJobFor, toastCrearHandoffError } from '@/components/matches/open-in-crear-button';
import { Button, DS_FOCUS_RING } from '@/components/ds/button';
import { ConfirmDialog } from '@/components/ds/confirm-dialog';
import { CoverImage } from '@/components/ds/cover-image';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ds/dialog';

const TILE_CLASS = 'group/tile relative h-48 overflow-hidden rounded-[var(--sp-radius-card)] border border-(--sp-hairline) bg-(--sp-canvas)';
const HIT_CLASS = cn('flex size-full flex-col justify-between gap-2 text-left focus-visible:-outline-offset-2', DS_FOCUS_RING);
const MENU_ITEM = 'cursor-pointer rounded-[var(--sp-radius-control)] px-3 py-2 outline-none data-highlighted:bg-white/10';

type MenuAction = { readonly key?: string; readonly label: string; readonly onSelect: () => void };

function TileMenu({ name, actions }: { name: string; actions: readonly MenuAction[] }): ReactNode {
  if (actions.length === 0) return null;
  const label = `Opciones de ${name}`;
  return (
    <DropdownMenu.Root>
      <DropdownMenu.Trigger asChild>
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          aria-label={label}
          title={label}
          className="absolute top-2 right-2 z-10 bg-black/70 text-white opacity-0 group-focus-within/tile:opacity-100 group-hover/tile:opacity-100 data-[state=open]:opacity-100 [@media(hover:none)]:opacity-100"
        >
          <Ellipsis aria-hidden />
        </Button>
      </DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content
          align="end"
          sideOffset={4}
          className="z-50 rounded-[var(--sp-radius-card)] border border-(--sp-hairline-strong) bg-(--sp-surface-elevated) p-1 text-[13px] text-(--sp-ink-1) shadow-xl"
        >
          {actions.map((action) => (
            <DropdownMenu.Item key={action.key ?? action.label} className={MENU_ITEM} onSelect={action.onSelect}>
              {action.label}
            </DropdownMenu.Item>
          ))}
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}

function tileName(map: string): string {
  return map.includes('.') ? map : prettyMapName(map);
}

function TileArt({ map, thumbnailUrl }: { map: string; thumbnailUrl?: string | undefined }): ReactNode {
  return (
    <>
      <span aria-hidden className="absolute inset-0">
        <CoverImage src={thumbnailUrl} fallback={<MapCover map={map} />} />
      </span>
      <span aria-hidden className="absolute inset-0 bg-gradient-to-t from-black/90 via-black/45 to-black/30" />
    </>
  );
}

type TileFaceProps = {
  map: string;
  thumbnailUrl?: string | undefined;
  note: ReactNode;
  date: string;
  heading: string;
  score: string;
  detail: string;
};

function TileFace({ map, thumbnailUrl, note, date, heading, score, detail }: TileFaceProps): ReactNode {
  return (
    <>
      <TileArt map={map} thumbnailUrl={thumbnailUrl} />
      <span className="relative flex min-h-7 flex-wrap items-center gap-1.5 px-3 pt-3 pr-11">{note}</span>
      <span className="relative flex flex-col gap-1 px-3 pb-3">
        <span className="flex items-baseline justify-between gap-2">
          <span className="min-w-0 text-[20px] font-semibold tracking-[-0.02em] wrap-anywhere text-white">{tileName(map)}</span>
          {score === '' ? null : (
            <span className="shrink-0 font-mono text-[16px] font-semibold tabular-nums text-white">{score.replace('-', ' : ')}</span>
          )}
        </span>
        {heading === '' ? null : <span className="line-clamp-2 text-[13px] wrap-anywhere text-white">{heading}</span>}
        <span className="text-xs wrap-anywhere text-white/75">{detail === '' ? date : `${detail} · ${date}`}</span>
      </span>
    </>
  );
}

function Note({ children }: { children: ReactNode }): ReactNode {
  return <span className="rounded bg-black/75 px-2 py-0.5 text-xs font-medium text-white">{children}</span>;
}

function TitleDialog({
  demo,
  onSaved,
  onClose,
}: {
  demo: LibraryDemo;
  onSaved: (saved: LibraryDemo) => void;
  onClose: () => void;
}): ReactNode {
  return (
    <Dialog open onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent>
        <DialogTitle>Título de la demo</DialogTitle>
        <DialogDescription className="sr-only">{demo.file_name}</DialogDescription>
        <DemoTitleEditor demo={demo} onSaved={onSaved} onClose={onClose} />
      </DialogContent>
    </Dialog>
  );
}

function draftKind(draft: StudioDraftEntry): string {
  if (draft.kind === 'summary') return 'Resumen';
  if (draft.kind === 'full-demo') return 'Demo completa';
  return draft.batchSize === undefined ? 'Short' : 'Lote';
}

function titleAction(demo: LibraryDemo, edit: () => void): MenuAction {
  return { label: demo.title ? 'Cambiar el título' : 'Poner título', onSelect: edit };
}

type MatchTileProps = {
  row: DemoRowGroup;
  format: ProduceFormat;
  library: LibraryDemoRow | undefined;
  drafts: readonly StudioDraftEntry[];
  onTitleSaved: (saved: LibraryDemo) => void;
  onDelete: () => Promise<void>;
};

export function MatchTile({ row, format, library, drafts, onTitleSaved, onDelete }: MatchTileProps): ReactNode {
  const router = useRouter();
  const { match, stage } = row;
  const [editing, setEditing] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [detail, setDetail] = useState(false);
  const [busy, setBusy] = useState(false);

  const teams = library === undefined ? null : libraryRowTeams(library.match);
  const { heading } = demoHeading({ title: library?.demo.title, teams: teams?.title ?? '', fallback: '' });
  const score = match.score === '' ? (teams?.score ?? '') : match.score;
  const mapName = tileName(match.map);
  const failure = stage === HUB_ROW_STAGE.failed ? tileFailure(match.failureReason) : null;
  const [draft, ...otherDrafts] = drafts;
  const retryable = failure !== null && failure.demoUsable && library !== undefined;
  let failureHint = failure?.hint ?? '';
  if (failure !== null && failure.demoUsable && library === undefined) failureHint = 'Bórrala y vuelve a añadirla.';

  const openWithLibrary = (pickPlayers: boolean) => {
    if (library === undefined || busy) return;
    setBusy(true);
    crearJobFor({ demo: library.demo, format, pickPlayers })
      .then((job) => router.push(flowHref(format, { job })))
      .catch((err: unknown) => {
        toastCrearHandoffError(err, library.demo);
        setBusy(false);
      });
  };

  const confirmDelete = async () => {
    try {
      await onDelete();
    } catch (err) {
      const message = deleteErrorMessage(err);
      if (deleteFeedbackTone(message) === 'notice') toast(message);
      else toast.error(message);
    }
  };

  const actions: MenuAction[] = [];
  if (stage === HUB_ROW_STAGE.ready && library !== undefined) {
    actions.push({ label: 'Cambiar jugador', onSelect: () => openWithLibrary(true) });
  }
  otherDrafts.forEach((other, index) => {
    actions.push({
      key: other.storageKey,
      label: `Otro borrador ${index + 1}: ${other.name || draftKind(other)}`,
      onSelect: () => router.push(other.href),
    });
  });
  if (library !== undefined) actions.push(titleAction(library.demo, () => setEditing(true)));
  if (failure !== null) actions.push({ label: 'Qué pasó', onSelect: () => setDetail(true) });
  actions.push({ label: 'Borrar demo', onSelect: () => setDeleting(true) });

  let href = draft?.href ?? produceHref(match.id, format);
  if (stage === HUB_ROW_STAGE.unpicked || (stage === HUB_ROW_STAGE.parsing && match.player === undefined)) {
    href = flowHref(format, { job: match.id });
  }

  let note: ReactNode = null;
  if (stage === HUB_ROW_STAGE.parsing) {
    note = (
      <Note>
        <Loader2 aria-hidden className="mr-1.5 inline size-3 animate-spin align-[-2px]" />
        Analizando
      </Note>
    );
  } else if (draft !== undefined) {
    note = <Note>Borrador guardado</Note>;
  } else if (format === 'short' && row.shorts.length > 0) {
    note = <Note>Shorts · {row.shorts.length}</Note>;
  } else if (format === 'full' && row.fulls.length > 0) {
    note = <Note>{fullChipLabel(row.fulls)}</Note>;
  }

  return (
    <li className={TILE_CLASS} title={library?.demo.file_name}>
      {failure === null ? (
        <Link href={href} className={HIT_CLASS}>
          <TileFace
            map={match.map}
            thumbnailUrl={match.thumbnailUrl}
            note={note}
            date={matchDateLabel(match)}
            heading={heading}
            score={score}
            detail={match.player ?? ''}
          />
        </Link>
      ) : (
        <div className="flex size-full flex-col justify-between gap-2 p-3">
          <TileArt map={match.map} thumbnailUrl={match.thumbnailUrl} />
          <span className="relative pr-9 text-[13px] font-semibold wrap-anywhere text-white">
            {mapName} · {matchDateLabel(match)}
          </span>
          <div role="status" className="relative flex flex-col gap-0.5">
            <span className="text-[13px] font-semibold text-(--sp-danger)">{failure.title}</span>
            <span className="text-xs text-white">{failureHint}</span>
          </div>
          <div className="relative flex gap-2">
            {retryable ? (
              <Button type="button" variant="secondary" size="sm" loading={busy} onClick={() => openWithLibrary(false)}>
                Reintentar
              </Button>
            ) : null}
            <Button type="button" variant="secondary" size="sm" onClick={() => setDeleting(true)}>
              Borrar
            </Button>
          </div>
        </div>
      )}

      <TileMenu name={mapName} actions={actions} />

      <ConfirmDialog
        open={deleting}
        onOpenChange={setDeleting}
        title={demoDeletePrompt(row) ?? `¿Borrar ${demoDeleteLabel(row, mapName)}?`}
        description={`Se borra ${demoDeleteLabel(row, mapName)}. No se puede deshacer.`}
        confirmLabel="Borrar"
        pendingLabel="Borrando…"
        onConfirm={confirmDelete}
      />
      {editing && library !== undefined ? (
        <TitleDialog demo={library.demo} onSaved={onTitleSaved} onClose={() => setEditing(false)} />
      ) : null}
      {detail && failure !== null ? (
        <Dialog open onOpenChange={setDetail}>
          <DialogContent>
            <DialogTitle>{failure.title}</DialogTitle>
            <DialogDescription>{retryable ? failure.retryMessage : failure.message}</DialogDescription>
          </DialogContent>
        </Dialog>
      ) : null}
    </li>
  );
}

type LibraryTileProps = { row: LibraryDemoRow; format: ProduceFormat; onTitleSaved: (saved: LibraryDemo) => void };

export function LibraryTile({ row, format, onTitleSaved }: LibraryTileProps): ReactNode {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [editing, setEditing] = useState(false);
  const { title, score } = libraryRowTeams(row.match);
  const { heading } = demoHeading({ title: row.demo.title, teams: title, fallback: '' });

  const open = () => {
    if (busy) return;
    setBusy(true);
    crearJobFor({ demo: row.demo, format })
      .then((job) => router.push(flowHref(format, { job })))
      .catch((err: unknown) => {
        toastCrearHandoffError(err, row.demo);
        setBusy(false);
      });
  };

  return (
    <li className={TILE_CLASS} title={row.demo.file_name}>
      <button type="button" className={HIT_CLASS} aria-busy={busy || undefined} onClick={open}>
        <TileFace
          map={row.match.map}
          note={busy ? <Note>Abriendo…</Note> : null}
          date={matchDateLabel({ playedAt: row.demo.imported_at, source: 'upload' })}
          heading={heading}
          score={score}
          detail=""
        />
      </button>
      <TileMenu name={prettyMapName(row.match.map)} actions={[titleAction(row.demo, () => setEditing(true))]} />
      {editing ? <TitleDialog demo={row.demo} onSaved={onTitleSaved} onClose={() => setEditing(false)} /> : null}
    </li>
  );
}
