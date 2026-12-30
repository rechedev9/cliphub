'use client';

import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { FolderOpen, HardDrive, Loader2, RefreshCw, Trash2 } from 'lucide-react';
import { listLibraryMatches } from '@/lib/api/library';
import type { StorageFile, StorageFiles } from '@/lib/api/storage';
import type { Match, Video } from '@/lib/api/types';
import { bulkDeleteSummary, deleteErrorMessage, deleteFeedbackTone } from '@/lib/delete-error';
import type { CountNoun } from '@/lib/records/selection';
import { settleEach, withoutKeys } from '@/lib/settle-each';
import { formatBytes, storageLoadErrorMessage } from '@/lib/storage';
import {
  STORAGE_FILE_KIND_LABEL,
  bulkDeleteWarning,
  countVideosLostWithCopies,
  formatFileDate,
  groupByFolder,
  groupByKind,
  libraryCopyLabel,
  libraryVideoFor,
  matchLabel,
  selectionParts,
  selectionState,
  splitPath,
  totalBytes,
  type FileGroup,
  type LibraryCopyMatch,
  type SelectionState,
} from '@/lib/storage-files';
import { studioQueryKeys } from '@/lib/studio-query/query-keys';
import { useCapturePreflight } from '@/lib/studio-query/use-capture-preflight';
import { useDeleteMatchMutation, useMatches } from '@/lib/studio-query/use-demos';
import {
  useDeleteStorageFileMutation,
  useRescanStorageFilesMutation,
  useRevealStorageFileMutation,
  useStorageFiles,
  useStorageUsage,
} from '@/lib/studio-query/use-storage';
import { useDeleteLoteShortMutation, useDeleteVideoMutation, useVideos } from '@/lib/studio-query/use-videos';
import { Badge } from '@/components/ds/badge';
import { Button } from '@/components/ds/button';
import { ConfirmDialog } from '@/components/ds/confirm-dialog';
import { EmptyState } from '@/components/ds/empty-state';
import { HubLayout } from '@/components/ds/hub-layout';
import { SectionHeader } from '@/components/ds/section-header';
import { SegmentedControl, type SegmentedOption } from '@/components/ds/segmented-control';
import { Surface } from '@/components/ds/surface';
import { Switch } from '@/components/ds/switch';
import { RowCheckbox, SelectAll, SelectionCheckbox } from './storage-selection';
import { StorageDiskWarning } from './storage-disk-warning';

const ARCHIVO: CountNoun = { one: 'archivo', many: 'archivos', feminine: false };
const GROUP_PREVIEW_ROWS = 6;
const CARD_LEFT = 'Su tarjeta sigue en Mis vídeos sin archivo: bórrala desde allí.';

type StorageScope = 'all' | 'demos' | 'videos' | 'studio_demos' | 'captures';
type MatchIndex = ReadonlyMap<string, Pick<Match, 'map' | 'player'>>;
type Removed = { freedBytes: number; label: string; cardLeft: boolean };
type DeleteCallbacks = {
  deleteFile: (path: string) => Promise<number>;
  deleteMatch: (jobId: string) => Promise<void>;
  deleteVideo: (videoId: string) => Promise<void>;
  deleteLoteShort: (input: { id: string; name: string }) => Promise<void>;
};

const SCOPE_OPTIONS: readonly SegmentedOption<StorageScope>[] = [
  { value: 'all', label: 'Todo' },
  { value: 'demos', label: 'Demos PC' },
  { value: 'videos', label: 'Vídeos' },
  { value: 'studio_demos', label: 'Copias Studio' },
  { value: 'captures', label: 'Capturas' },
];

export function StorageFilesScreen({ children }: { children?: ReactNode }): ReactNode {
  const queryClient = useQueryClient();
  const filesQuery = useStorageFiles();
  const usageQuery = useStorageUsage();
  const matchesQuery = useMatches();
  const videosQuery = useVideos();
  const libraryMatchesQuery = useQuery<readonly LibraryCopyMatch[]>({
    queryKey: ['storage', 'library-matches'],
    queryFn: () => listLibraryMatches().catch(() => []),
    staleTime: 60_000,
  });
  const rescanMutation = useRescanStorageFilesMutation();

  const [scope, setScope] = useState<StorageScope>('all');
  const [notice, setNotice] = useState<{ text: string; failed: boolean } | null>(null);
  const [rescanError, setRescanError] = useState<string | null>(null);
  const [jumpToCaptures, setJumpToCaptures] = useState(false);
  const capturesRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!jumpToCaptures) return;
    if (scope !== 'all' && scope !== 'captures') return;
    capturesRef.current?.scrollIntoView({ block: 'start' });
    setJumpToCaptures(false);
  }, [jumpToCaptures, scope]);

  const files = filesQuery.data;
  const scanning = files?.scanning ?? false;

  const matches = useMemo<MatchIndex>(
    () => new Map((matchesQuery.data ?? []).map((match) => [match.id, match])),
    [matchesQuery.data],
  );
  const videos = videosQuery.data ?? [];
  const libraryMatches = libraryMatchesQuery.data ?? [];

  const rescan = async (): Promise<void> => {
    setNotice(null);
    setRescanError(null);
    try {
      await rescanMutation.mutateAsync();
    } catch (err) {
      setRescanError(storageLoadErrorMessage(err));
    }
  };

  const removeFile = ({ freedBytes, label, cardLeft }: Removed): void => {
    setNotice({
      text: `${label}: se han liberado ${formatBytes(freedBytes)}.${cardLeft ? ` ${CARD_LEFT}` : ''}`,
      failed: cardLeft,
    });
  };

  const onReload = (): void => {
    void queryClient.invalidateQueries({ queryKey: studioQueryKeys.storage.all });
  };

  const demosTotal = totalBytes(files?.demos ?? []);
  const videosTotal = totalBytes(files?.videos ?? []);
  const studioDemosTotal = totalBytes(files?.studioDemos ?? []);
  const disk = useCapturePreflight().data?.disk;
  const recoverable = usageQuery.data?.jobs.reduce((sum, job) => sum + (job.freeable ? job.captureBytes : 0), 0);
  const capturesTotal = usageQuery.data?.totalBytes ?? 0;

  let body: ReactNode;
  if (filesQuery.isLoading && files === undefined) {
    body = (
      <div role="status" aria-label="Buscando las demos y los vídeos de tu PC" className="space-y-4">
        <div className="h-28 w-full animate-pulse rounded-[var(--sp-radius-card)] border border-(--sp-hairline) bg-(--sp-surface-card)" />
        <div className="h-64 w-full animate-pulse rounded-[var(--sp-radius-card)] border border-(--sp-hairline) bg-(--sp-surface-card)" />
      </div>
    );
  } else if (filesQuery.isError && files === undefined) {
    body = (
      <EmptyState
        icon={<HardDrive />}
        title="No se pudieron leer los archivos de tu PC"
        description="Comprueba que Studio sigue en marcha e inténtalo de nuevo."
        action={
          <Button type="button" variant="secondary" onClick={() => void filesQuery.refetch()}>
            Reintentar
          </Button>
        }
      />
    );
  } else if (files !== undefined) {
    body = (
      <div className="flex flex-col gap-6">
        <StorageDiskWarning
          disk={disk}
          recoverableBytes={recoverable}
          onReviewCaptures={() => {
            setScope('captures');
            setJumpToCaptures(true);
          }}
        />
        <StorageBreakdownCard
          demosBytes={demosTotal}
          demosCount={files.demos.length}
          demosPending={files.scanning && files.scannedAt === null}
          videosBytes={videosTotal}
          videosCount={files.videos.length}
          studioDemosBytes={studioDemosTotal}
          studioDemosCount={files.studioDemos.length}
          capturesBytes={capturesTotal}
        />

        <div className="flex flex-wrap gap-x-6 gap-y-1 text-[13px] text-(--sp-ink-2)">
          {disk?.known && disk.free_bytes !== undefined && <span>Disco de Studio · {formatBytes(disk.free_bytes)} libres</span>}
          {recoverable !== undefined && <span>Capturas que puedes liberar · {formatBytes(recoverable)}</span>}
        </div>
        <ReadyBody
          scope={scope}
          files={files}
          matches={matches}
          videos={videos}
          libraryMatches={libraryMatches}
          onRemoved={removeFile}
          onReload={onReload}
        />

        {scope === 'all' || scope === 'captures' ? <div ref={capturesRef} className="scroll-mt-14">{children}</div> : null}
      </div>
    );
  }

  return (
    <HubLayout
      title="Almacenamiento"
      description="Dónde están las demos de tu PC, los vídeos creados por Studio y las capturas temporales."
      meta={
        scanning ? (
          <Badge tone="brand" dot pulse>
            Buscando demos…
          </Badge>
        ) : undefined
      }
      actions={
        <Button
          type="button"
          variant="secondary"
          size="sm"
          disabled={files === undefined || scanning || rescanMutation.isPending}
          onClick={() => void rescan()}
        >
          {scanning || rescanMutation.isPending ? (
            <Loader2 aria-hidden className="size-3.5 animate-spin motion-reduce:animate-none" />
          ) : (
            <RefreshCw aria-hidden className="size-3.5" />
          )}
          {scanning ? 'Buscando demos…' : 'Buscar de nuevo'}
        </Button>
      }
      toolbar={
        <div className="flex w-full flex-wrap items-center justify-between gap-3">
          <SegmentedControl
            value={scope}
            onValueChange={setScope}
            options={SCOPE_OPTIONS}
            aria-label="Filtrar categoría de almacenamiento"
          />
          {files ? (
            <span className="truncate font-mono text-xs text-(--sp-ink-3)" title={files.dataDir}>
              {files.dataDir}
            </span>
          ) : null}
        </div>
      }
    >
      {notice ? (
        <Surface
          level="z2"
          radius="card"
          role="status"
          className="mb-4 px-4 py-3 text-[13px]"
        >
          <span className={notice.failed ? 'text-(--sp-warning)' : 'text-(--sp-success)'}>
            {notice.text}
          </span>
        </Surface>
      ) : null}
      {rescanError ? (
        <p role="alert" className="mb-4 text-[13px] text-(--sp-danger)">
          {rescanError}
        </p>
      ) : null}
      {body}
    </HubLayout>
  );
}

function StorageBreakdownCard({
  demosBytes,
  demosCount,
  demosPending,
  videosBytes,
  videosCount,
  studioDemosBytes,
  studioDemosCount,
  capturesBytes,
}: {
  demosBytes: number;
  demosCount: number;
  demosPending: boolean;
  videosBytes: number;
  videosCount: number;
  studioDemosBytes: number;
  studioDemosCount: number;
  capturesBytes: number;
}): ReactNode {
  const total = demosBytes + videosBytes + studioDemosBytes + capturesBytes;
  const pct = (bytes: number): number => (total > 0 ? Math.max(bytes > 0 ? 2 : 0, (bytes / total) * 100) : 0);

  const items = [
    {
      key: 'demos',
      label: 'Demos en tu PC',
      bytes: demosBytes,
      detail: demosPending ? 'Buscando…' : `${demosCount} ${demosCount === 1 ? 'archivo' : 'archivos'}`,
      dotClass: 'bg-(--sp-ink-2)',
    },
    {
      key: 'videos',
      label: 'Vídeos de Studio',
      bytes: videosBytes,
      detail: `${videosCount} ${videosCount === 1 ? 'archivo' : 'archivos'}`,
      dotClass: 'bg-(--sp-brand-pulse)',
    },
    {
      key: 'studio-demos',
      label: 'Copias de Studio',
      bytes: studioDemosBytes,
      detail: `${studioDemosCount} ${studioDemosCount === 1 ? 'archivo' : 'archivos'}`,
      dotClass: 'bg-(--sp-warning)',
    },
    {
      key: 'captures',
      label: 'Capturas temporales',
      bytes: capturesBytes,
      detail: 'Demos completas',
      dotClass: 'bg-(--sp-success)',
    },
  ];

  return (
    <Surface level="z2" radius="card" className="flex flex-col gap-4 p-5">
      <div className="flex flex-wrap items-baseline justify-between gap-3">
        <div>
          <p className="text-xs font-medium text-(--sp-ink-3)">Espacio total indexado</p>
          <p className="mt-0.5 font-mono text-[22px] font-semibold tracking-tight text-(--sp-ink-1) tabular-nums">
            {demosPending && total === 0 ? 'Calculando…' : formatBytes(total)}
          </p>
        </div>
      </div>

      <div
        aria-label="Distribución de espacio en disco"
        className="flex h-2.5 w-full overflow-hidden rounded-full bg-(--sp-surface-elevated)"
      >
        {items.map((item) => {
          const width = pct(item.bytes);
          if (width === 0) return null;
          return (
            <span
              key={item.key}
              className={`h-full ${item.dotClass} transition-[width] duration-300`}
              style={{ width: `${width}%` }}
              title={`${item.label}: ${formatBytes(item.bytes)}`}
            />
          );
        })}
      </div>

      <dl className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {items.map((item) => (
          <div
            key={item.key}
            className="flex flex-col gap-1 rounded-[var(--sp-radius-control)] border border-(--sp-hairline) bg-(--sp-surface-shell) px-3 py-2.5"
          >
            <dt className="flex items-center gap-2 text-xs text-(--sp-ink-2)">
              <span aria-hidden className={`size-2 shrink-0 rounded-full ${item.dotClass}`} />
              <span className="truncate">{item.label}</span>
            </dt>
            <dd className="flex items-baseline justify-between gap-2">
              <span className="font-mono text-sm font-semibold text-(--sp-ink-1) tabular-nums">
                {item.key === 'demos' && demosPending ? '…' : formatBytes(item.bytes)}
              </span>
              <span className="text-xs text-(--sp-ink-3) tabular-nums">{item.detail}</span>
            </dd>
          </div>
        ))}
      </dl>
    </Surface>
  );
}

function ReadyBody({
  scope,
  files,
  matches,
  videos,
  libraryMatches,
  onRemoved,
  onReload,
}: {
  scope: StorageScope;
  files: StorageFiles;
  matches: MatchIndex;
  videos: readonly Video[];
  libraryMatches: readonly LibraryCopyMatch[];
  onRemoved: (removed: Removed) => void;
  onReload: () => void;
}): ReactNode {
  const deleteFileMutation = useDeleteStorageFileMutation();
  const deleteMatchMutation = useDeleteMatchMutation();
  const deleteVideoMutation = useDeleteVideoMutation();
  const deleteLoteShortMutation = useDeleteLoteShortMutation();

  const callbacks: DeleteCallbacks = {
    deleteFile: (path) => deleteFileMutation.mutateAsync(path),
    deleteMatch: (jobId) => deleteMatchMutation.mutateAsync(jobId),
    deleteVideo: (videoId) => deleteVideoMutation.mutateAsync(videoId),
    deleteLoteShort: (input) => deleteLoteShortMutation.mutateAsync(input),
  };

  const [largest, setLargest] = useState(false);
  const order = useMemo(() => (items: readonly StorageFile[]) => largest
    ? [...items].sort((a, b) => b.sizeBytes - a.sizeBytes) : items, [largest]);
  const demoGroups = useMemo(() => groupByFolder(order(files.demos)), [files.demos, order]);
  const videoGroups = useMemo(() => groupByKind(order(files.videos)), [files.videos, order]);
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set());
  const [bulkBusy, setBulkBusy] = useState(false);
  const [bulkResult, setBulkResult] = useState<{ text: string; failed: boolean } | null>(null);

  const copies = files.studioDemos.filter(hasJob);
  const chosen = [...files.demos, ...files.videos, ...copies].filter((file) => selected.has(file.path));
  const parts = selectionParts(chosen);
  const lostVideos = countVideosLostWithCopies(chosen, files.videos, videos);

  const toggle = (paths: readonly string[], on: boolean): void => {
    setSelected((current) => {
      const next = new Set(current);
      for (const path of paths) {
        if (on) next.add(path);
        else next.delete(path);
      }
      return next;
    });
  };

  const deleteChosen = async (): Promise<void> => {
    setBulkBusy(true);
    setBulkResult(null);
    const loose = await settleEach(
      chosen.filter((file) => file.kind !== 'studio_demo'),
      (file) => deleteStorageEntry(file, videos, callbacks),
    );
    const copies = await settleEach(
      chosen.filter((file) => file.kind === 'studio_demo'),
      (file) => deleteStorageEntry(file, videos, callbacks),
    );
    const done = [...loose.done, ...copies.done];
    const failed = [...loose.failed, ...copies.failed];
    const freed = done.reduce((sum, { value }) => sum + value.freed, 0);
    const cardsLeft = done.filter(({ value }) => value.cardLeft).length;
    const summary = bulkDeleteSummary({
      deleted: done.length,
      failed: failed.length,
      noun: ARCHIVO,
      freed: freed > 0 ? formatBytes(freed) : undefined,
      reason: failed[0] ? deleteErrorMessage(failed[0].error) : undefined,
    });
    setBulkResult({ failed: failed.length > 0 || cardsLeft > 0, text: summary + cardsLeftText(cardsLeft) });
    setSelected((current) => withoutKeys(current, done.map(({ item }) => item.path)));
    setBulkBusy(false);
    onReload();
  };

  const selectionProps = (items: readonly StorageFile[]): GroupSelection => ({
    selection: selectionState(items, selected, { key: (file) => file.path, bytes: (file) => file.sizeBytes }),
    onToggle: (on) => toggle(items.map((file) => file.path), on),
    disabled: bulkBusy,
  });
  const rowProps = (file: StorageFile): RowSelection => ({
    disabled: bulkBusy,
    checked: selected.has(file.path),
    onToggle: () => toggle([file.path], !selected.has(file.path)),
  });

  const showDemos = scope === 'all' || scope === 'demos';
  const showVideos = scope === 'all' || scope === 'videos';
  const showCopies = scope === 'all' || scope === 'studio_demos';

  return (
    <div className="flex flex-col gap-6">
      <div className="flex items-center gap-2.5 text-[13px] text-(--sp-ink-2)">
        <Switch
          checked={largest}
          onCheckedChange={setLargest}
          aria-labelledby="storage-sort-largest-label"
        />
        <span id="storage-sort-largest-label" className="cursor-pointer select-none" onClick={() => setLargest((prev) => !prev)}>
          Archivos más grandes primero en cada grupo
        </span>
      </div>
      {showDemos ? (
        <Surface level="z2" radius="card" className="flex flex-col gap-4 p-5">
          <SectionHeader
            className="sm:flex-nowrap"
            title="Demos originales fuera de Studio"
            count={files.demos.length}
            description="Archivos .dem encontrados en tus discos, agrupados por carpeta."
            actions={<SelectAll label="Seleccionar todas las demos de tu PC" {...selectionProps(files.demos)} />}
          />
          {demoGroups.length === 0 ? (
            <EmptyLine>
              {files.scanning ? 'Buscando en todos tus discos. La lista se completa sola.' : 'No hay demos en tu PC fuera de Studio.'}
            </EmptyLine>
          ) : (
            <div className="flex flex-col gap-3">
              {demoGroups.map((group) => (
                <Group key={group.key} group={group} {...selectionProps(group.files)}>
                  {group.files.map((file) => (
                    <FileRow
                      key={file.path}
                      file={file}
                      title={splitPath(file.path).name}
                      videos={videos}
                      callbacks={callbacks}
                      onRemoved={onRemoved}
                      {...rowProps(file)}
                    />
                  ))}
                </Group>
              ))}
            </div>
          )}
        </Surface>
      ) : null}

      {showVideos ? (
        <Surface level="z2" radius="card" className="flex flex-col gap-4 p-5">
          <SectionHeader
            className="sm:flex-nowrap"
            title="Vídeos creados por Studio"
            count={files.videos.length}
            description={
              <>
                Guardados en <span className="font-mono break-all text-(--sp-ink-2)">{files.dataDir}</span>
              </>
            }
            actions={<SelectAll label="Seleccionar todos los vídeos de Studio" {...selectionProps(files.videos)} />}
          />
          {videoGroups.length === 0 ? (
            <EmptyLine>Todavía no has creado ningún vídeo.</EmptyLine>
          ) : (
            <div className="flex flex-col gap-3">
              {videoGroups.map((group) => (
                <Group key={group.key} group={group} {...selectionProps(group.files)}>
                  {group.files.map((file) => (
                    <FileRow
                      key={file.path}
                      file={file}
                      {...rowProps(file)}
                      title={matchLabel(file.jobId, matches) ?? splitPath(file.path).name}
                      subtitle={matchLabel(file.jobId, matches) ? splitPath(file.path).name : undefined}
                      videos={videos}
                      callbacks={callbacks}
                      onRemoved={onRemoved}
                    />
                  ))}
                </Group>
              ))}
            </div>
          )}
        </Surface>
      ) : null}

      {showCopies ? (
        <Surface level="z2" radius="card" className="flex flex-col gap-4 p-5">
          <SectionHeader
            className="sm:flex-nowrap"
            title="Copias de demos en Studio"
            count={files.studioDemos.length}
            description="Al cargar una demo, Studio guarda una copia para analizarla y grabarla. Borrar la partida quita la copia, sus vídeos y sus capturas. Tu .dem original no se toca."
            actions={<SelectAll label="Seleccionar todas las copias de Studio" {...selectionProps(copies)} />}
          />
          {files.studioDemos.length === 0 ? (
            <EmptyLine>Studio no guarda ninguna copia.</EmptyLine>
          ) : (
            <Surface level="z1" radius="card" className="overflow-hidden">
              <ul className="divide-y divide-(--sp-hairline)">
                {order(files.studioDemos).map((file) => (
                  <StudioDemoRow
                    key={file.path}
                    file={file}
                    label={matchLabel(file.jobId, matches) ?? libraryCopyLabel(file.path, libraryMatches)}
                    onDeleteMatch={callbacks.deleteMatch}
                    onDeleted={onReload}
                    {...rowProps(file)}
                  />
                ))}
              </ul>
            </Surface>
          )}
        </Surface>
      ) : null}

      {bulkResult && chosen.length === 0 ? (
        <Surface level="z2" radius="card" role="status" className="px-4 py-3 text-[13px]">
          <span className={bulkResult.failed ? 'text-(--sp-warning)' : 'text-(--sp-success)'}>
            {bulkResult.text}
          </span>
        </Surface>
      ) : null}

      {chosen.length > 0 ? (
        <Surface
          level="z3"
          radius="card"
          role="region"
          aria-label="Selección de archivos"
          className="sticky bottom-4 z-20 flex flex-wrap items-center justify-between gap-3 px-4 py-3"
        >
          <div className="flex flex-wrap items-center gap-3">
            <Badge tone="brand" mono>
              {chosen.length} {chosen.length === 1 ? ARCHIVO.one : ARCHIVO.many}
            </Badge>
            <span className="font-mono text-xs text-(--sp-ink-2) tabular-nums">
              {formatBytes(totalBytes(chosen))}
            </span>
            {parts.length > 1 ? (
              <span className="text-xs text-(--sp-ink-2)">
                {parts.map((part) => `${part.label}: ${part.count}`).join(' · ')}
              </span>
            ) : null}
            {bulkResult ? (
              <span className={bulkResult.failed ? 'text-xs text-(--sp-warning)' : 'text-xs text-(--sp-success)'}>
                {bulkResult.text}
              </span>
            ) : null}
          </div>
          <div className="flex items-center gap-2">
            <Button type="button" variant="ghost" size="sm" disabled={bulkBusy} onClick={() => setSelected(new Set())}>
              Cancelar selección
            </Button>
            <ConfirmDialog
              title={`Borrar ${chosen.length} ${chosen.length === 1 ? ARCHIVO.one : ARCHIVO.many}`}
              description={<>{bulkDeleteWarning(chosen)} No se puede deshacer.
                {lostVideos > 0 ? (
                  <span className="mt-2 block font-semibold text-(--sp-warning)">
                    {`Con esas partidas se borran también vídeos que no has marcado: al menos ${lostVideos}, contando las Cinemáticas.`}
                  </span>
                ) : null}
                <span className="mt-2 block font-semibold">Selección · {formatBytes(totalBytes(chosen))}</span>
                {parts.map((part) => (
                  <span className="block" key={part.key}>{part.label}: {part.count} · {formatBytes(part.bytes)}</span>
                ))}
                <span className="mt-1 block max-h-[30vh] overflow-y-auto">
                  {chosen.map((file) => <span className="block break-all py-1" key={file.path}>{file.path}</span>)}
                </span></>}
              confirmLabel="Borrar seleccionados"
              pendingLabel="Borrando…"
              tone="destructive"
              onConfirm={deleteChosen}
              trigger={
                <Button type="button" variant="destructive" size="sm" loading={bulkBusy}>
                  <Trash2 aria-hidden className="size-3.5" />
                  Borrar seleccionados
                </Button>
              }
            />
          </div>
        </Surface>
      ) : null}
    </div>
  );
}

type GroupSelection = { selection: SelectionState; onToggle: (on: boolean) => void; disabled: boolean };
type RowSelection = { checked: boolean; onToggle: () => void; disabled: boolean };

function Group({
  group,
  children,
  ...selectionProps
}: GroupSelection & {
  group: FileGroup;
  children: ReactNode[];
}): ReactNode {
  const [open, setOpen] = useState(false);
  const hidden = open ? 0 : Math.max(0, children.length - GROUP_PREVIEW_ROWS);
  return (
    <Surface level="z1" radius="card" className="overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-(--sp-hairline) bg-(--sp-surface-elevated)/40 px-3.5 py-2.5">
        <label className="flex min-w-0 cursor-pointer items-center gap-2.5">
          <SelectionCheckbox label={`Elegir todos los archivos de ${group.label}`} {...selectionProps} />
          <span className="min-w-0 truncate font-mono text-xs text-(--sp-ink-1)" title={group.label}>
            {group.label}
          </span>
        </label>
        <Badge tone="neutral" mono>
          {formatBytes(group.totalBytes)} · {group.files.length} {group.files.length === 1 ? 'archivo' : 'archivos'}
        </Badge>
      </div>
      <ul className="divide-y divide-(--sp-hairline)">
        {hidden > 0 ? children.slice(0, GROUP_PREVIEW_ROWS) : children}
      </ul>
      {hidden > 0 ? (
        <button
          type="button"
          onClick={() => setOpen(true)}
          className="h-9 w-full border-t border-(--sp-hairline) px-3.5 text-left text-xs font-medium text-(--sp-ink-2) transition-colors hover:bg-(--sp-surface-elevated) hover:text-(--sp-ink-1)"
        >
          Mostrar {hidden === 1 ? 'el archivo restante' : `los ${hidden} archivos restantes`}
        </button>
      ) : null}
    </Surface>
  );
}

function EmptyLine({ children }: { children: ReactNode }): ReactNode {
  return (
    <Surface level="z1" radius="card" className="px-4 py-3 text-[13px] text-(--sp-ink-2)">
      {children}
    </Surface>
  );
}

function FileRow({
  file,
  title,
  subtitle,
  videos,
  callbacks,
  onRemoved,
  ...rowSelection
}: RowSelection & {
  file: StorageFile;
  title: string;
  subtitle?: string;
  videos: readonly Video[];
  callbacks: DeleteCallbacks;
  onRemoved: (removed: Removed) => void;
}): ReactNode {
  const [error, setError] = useState<string | null>(null);
  const meta = [subtitle, formatBytes(file.sizeBytes), formatFileDate(file.modifiedAt)].filter(Boolean).join(' · ');

  const confirm = async (): Promise<void> => {
    setError(null);
    try {
      const { freed, cardLeft } = await deleteStorageEntry(file, videos, callbacks);
      onRemoved({ freedBytes: freed, label: title, cardLeft });
    } catch (err) {
      setError(deleteErrorMessage(err));
    }
  };

  return (
    <li className="flex flex-col gap-1.5 px-3.5 py-2.5 transition-colors hover:bg-(--sp-surface-elevated)/50">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <label className="flex min-w-0 flex-1 cursor-pointer items-center gap-3">
          <RowCheckbox name={title} {...rowSelection} />
          <div className="flex min-w-0 flex-col gap-0.5">
            <span className="truncate text-[13px] font-medium text-(--sp-ink-1)" title={file.path}>
              {title}
            </span>
            <span className="font-mono text-xs text-(--sp-ink-3) tabular-nums">{meta}</span>
          </div>
        </label>
        <div className="flex items-center gap-1">
          <RevealButton path={file.path} name={title} />
          <ConfirmDialog
            title={`Borrar ${title}`}
            description={`${file.kind === 'demo' ? 'Se borra este .dem de tu PC.' : `Se borra este vídeo (${STORAGE_FILE_KIND_LABEL[file.kind]}).`} No se puede deshacer.`}
            confirmLabel="Borrar"
            pendingLabel="Borrando…"
            tone="destructive"
            onConfirm={confirm}
            trigger={
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="hover:bg-(--sp-danger)/12 hover:text-(--sp-danger)"
                aria-label={`Borrar ${title}`}
              >
                <Trash2 aria-hidden className="size-3.5" />
                Borrar
              </Button>
            }
          />
        </div>
      </div>
      {error ? (
        <p
          role="status"
          className={deleteFeedbackTone(error) === 'notice' ? 'text-xs text-(--sp-ink-2)' : 'text-xs text-(--sp-danger)'}
        >
          {error}
        </p>
      ) : null}
    </li>
  );
}

function StudioDemoRow({
  file,
  label,
  onDeleteMatch,
  onDeleted,
  ...rowSelection
}: RowSelection & {
  file: StorageFile;
  label: string | null;
  onDeleteMatch: (jobId: string) => Promise<void>;
  onDeleted: () => void;
}): ReactNode {
  const [error, setError] = useState<string | null>(null);
  const title = label ?? (file.jobId ? 'Partida sin nombre' : 'Demo de la biblioteca');
  const jobId = file.jobId;

  const confirm = async (): Promise<void> => {
    if (jobId === undefined) return;
    setError(null);
    try {
      await onDeleteMatch(jobId);
      onDeleted();
    } catch (err) {
      setError(deleteErrorMessage(err));
    }
  };

  return (
    <li className="flex flex-col gap-1.5 px-3.5 py-2.5 transition-colors hover:bg-(--sp-surface-elevated)/50">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <label className={`flex min-w-0 flex-1 items-center gap-3 ${jobId === undefined ? '' : 'cursor-pointer'}`}>
          {jobId === undefined ? (
            <span aria-hidden className="size-4 shrink-0" />
          ) : (
            <RowCheckbox name={title} {...rowSelection} />
          )}
          <div className="flex min-w-0 flex-col gap-0.5">
            <span className="truncate text-[13px] font-medium text-(--sp-ink-1)" title={file.path}>
              {title}
            </span>
            <span className="font-mono text-xs text-(--sp-ink-3) tabular-nums">
              {formatBytes(file.sizeBytes)} · {formatFileDate(file.modifiedAt)}
            </span>
          </div>
        </label>
        <div className="flex items-center gap-1">
          <RevealButton path={file.path} name={title} />
          {jobId !== undefined ? (
            <ConfirmDialog
              title={`Borrar partida ${title}`}
              description="Se borra la partida de Studio con sus vídeos y capturas. No se puede deshacer."
              confirmLabel="Borrar partida"
              pendingLabel="Borrando…"
              tone="destructive"
              onConfirm={confirm}
              trigger={
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="hover:bg-(--sp-danger)/12 hover:text-(--sp-danger)"
                >
                  <Trash2 aria-hidden className="size-3.5" />
                  Borrar partida
                </Button>
              }
            />
          ) : null}
        </div>
      </div>
      {error ? (
        <p
          role="status"
          className={deleteFeedbackTone(error) === 'notice' ? 'text-xs text-(--sp-ink-2)' : 'text-xs text-(--sp-danger)'}
        >
          {error}
        </p>
      ) : null}
    </li>
  );
}

function RevealButton({ path, name }: { path: string; name: string }): ReactNode {
  const [failed, setFailed] = useState(false);
  const revealMutation = useRevealStorageFileMutation();
  return (
    <Button
      type="button"
      variant="ghost"
      size="sm"
      disabled={revealMutation.isPending}
      onClick={() => {
        setFailed(false);
        revealMutation.mutateAsync(path).catch(() => setFailed(true));
      }}
      aria-label={`Mostrar ${name} en la carpeta`}
      title={failed ? 'No se pudo abrir la carpeta. Pulsa Buscar de nuevo.' : path}
    >
      <FolderOpen aria-hidden className="size-3.5" />
      <span className="hidden lg:inline">{failed ? 'No se pudo abrir' : 'Mostrar en carpeta'}</span>
    </Button>
  );
}

function hasJob(file: StorageFile): boolean {
  return file.jobId !== undefined;
}

function hasVideoCard(file: StorageFile): boolean {
  return file.kind === 'short' || file.kind === 'full_demo';
}

function cardsLeftText(count: number): string {
  if (count === 0) return '';
  if (count === 1) return ' Un vídeo borrado sigue en Mis vídeos sin archivo: bórralo desde allí.';
  return ` ${count} vídeos borrados siguen en Mis vídeos sin archivo: bórralos desde allí.`;
}

async function deleteStorageEntry(
  file: StorageFile,
  videos: readonly Video[],
  callbacks: DeleteCallbacks,
): Promise<{ freed: number; cardLeft: boolean }> {
  if (file.kind === 'studio_demo') {
    if (file.jobId === undefined) throw new Error('Esta copia no tiene partida que borrar.');
    await callbacks.deleteMatch(file.jobId);
    return { freed: file.sizeBytes, cardLeft: false };
  }
  const card = hasVideoCard(file) ? libraryVideoFor(videos, file) : null;
  if (card !== null && card.loteShort !== null) {
    await callbacks.deleteLoteShort({ id: card.id, name: card.loteShort });
  }
  const freed = await callbacks.deleteFile(file.path);
  if (card === null || card.loteShort !== null) return { freed, cardLeft: false };
  const cardLeft = await callbacks.deleteVideo(card.id).then(
    () => false,
    () => true,
  );
  return { freed, cardLeft };
}
