import { isLote } from './api/auto-shorts.ts';
import type { LibraryMatch } from './api/library.ts';
import { DEFAULT_VARIANT } from './api/reel-store.ts';
import type { StorageFile, StorageFileKind } from './api/storage.ts';
import type { Match, Video } from './api/types.ts';
import { prettyMapName } from './format.ts';
import { teamLabel } from './library/partidas.ts';

export const STORAGE_FILE_KIND_LABEL = {
  demo: 'Demo',
  studio_demo: 'Copia de Studio',
  short: 'Short',
  full_demo: 'Demo completa',
  stream: 'Clip de stream',
  editor: 'Editor',
  cloud: 'Nube',
} as const satisfies Record<StorageFileKind, string>;

/** Splits a Windows or POSIX path into its folder and file name. */
export function splitPath(path: string): { folder: string; name: string } {
  const cut = Math.max(path.lastIndexOf('\\'), path.lastIndexOf('/'));
  if (cut < 0) return { folder: '', name: path };
  return { folder: path.slice(0, cut), name: path.slice(cut + 1) };
}

export type FileGroup = { key: string; label: string; totalBytes: number; files: StorageFile[] };

function groupFiles(files: readonly StorageFile[], keyOf: (file: StorageFile) => string): FileGroup[] {
  const groups = new Map<string, FileGroup>();
  for (const file of files) {
    const key = keyOf(file);
    const group = groups.get(key) ?? { key, label: key, totalBytes: 0, files: [] };
    group.totalBytes += file.sizeBytes;
    group.files.push(file);
    groups.set(key, group);
  }
  return [...groups.values()].sort((a, b) => b.totalBytes - a.totalBytes);
}

/** Demos grouped by folder, the heaviest folder first, so the user sees where they pile up. */
export function groupByFolder(files: readonly StorageFile[]): FileGroup[] {
  return groupFiles(files, (file) => splitPath(file.path).folder);
}

/** Studio videos grouped by kind (Shorts, Demo completa...), the heaviest first. */
export function groupByKind(files: readonly StorageFile[]): FileGroup[] {
  return groupFiles(files, (file) => file.kind).map((group) => ({
    ...group,
    label: STORAGE_FILE_KIND_LABEL[group.files[0].kind],
  }));
}

export function totalBytes(files: readonly StorageFile[]): number {
  return files.reduce((sum, file) => sum + file.sizeBytes, 0);
}

export type SelectionState = { count: number; total: number; bytes: number; totalBytes: number };

export function selectionState<T>(
  items: readonly T[],
  selected: ReadonlySet<string>,
  read: { key: (item: T) => string; bytes: (item: T) => number },
): SelectionState {
  const state: SelectionState = { count: 0, total: items.length, bytes: 0, totalBytes: 0 };
  for (const item of items) {
    const bytes = read.bytes(item);
    state.totalBytes += bytes;
    if (!selected.has(read.key(item))) continue;
    state.count += 1;
    state.bytes += bytes;
  }
  return state;
}

export type SelectionPart = { key: 'demos' | 'videos' | 'copies'; label: string; count: number; bytes: number };

export function selectionParts(files: readonly StorageFile[]): SelectionPart[] {
  const demos = files.filter((file) => file.kind === 'demo');
  const copies = files.filter((file) => file.kind === 'studio_demo');
  const videos = files.filter((file) => file.kind !== 'demo' && file.kind !== 'studio_demo');
  const parts: SelectionPart[] = [
    { key: 'demos', label: 'Demos en tu PC', count: demos.length, bytes: totalBytes(demos) },
    { key: 'videos', label: 'Vídeos de Studio', count: videos.length, bytes: totalBytes(videos) },
    { key: 'copies', label: 'Copias de Studio', count: copies.length, bytes: totalBytes(copies) },
  ];
  return parts.filter((part) => part.count > 0);
}

export function countVideosLostWithCopies(
  chosen: readonly StorageFile[],
  videos: readonly StorageFile[],
  cards: readonly Pick<Video, 'jobId' | 'cinematic'>[],
): number {
  const jobs = new Set(chosen.filter((file) => file.kind === 'studio_demo').map((file) => file.jobId));
  const paths = new Set(chosen.map((file) => file.path));
  const files = videos.filter(
    (file) => (file.kind === 'short' || file.kind === 'full_demo') && file.jobId !== undefined && jobs.has(file.jobId) && !paths.has(file.path),
  );
  const cinematics = cards.filter((card) => card.cinematic === true && jobs.has(card.jobId));
  return files.length + cinematics.length;
}

/** "Mirage · s1mple" for a file of a known match, else null. */
export function matchLabel(jobId: string | undefined, matches: ReadonlyMap<string, Pick<Match, 'map' | 'player'>>): string | null {
  const match = jobId === undefined ? undefined : matches.get(jobId);
  if (match === undefined) return null;
  const map = prettyMapName(match.map);
  return match.player ? `${map} · ${match.player}` : map;
}

export type LibraryCopyMatch = Pick<LibraryMatch, 'demo_id' | 'map' | 'teams'>;

/** "Mirage · Vitality 13-9 NAVI" for a library copy (`…/library/<demo id>/demo.dem`) of a known match, else null. */
export function libraryCopyLabel(path: string, matches: readonly LibraryCopyMatch[]): string | null {
  const parts = path.split(/[\\/]/);
  const at = parts.lastIndexOf('library');
  const demoId = at >= 0 ? parts[at + 1] : undefined;
  const match = demoId === undefined ? undefined : matches.find((entry) => entry.demo_id === demoId);
  if (match === undefined) return null;
  const map = prettyMapName(match.map);
  const [a, b] = match.teams;
  if (a === undefined || b === undefined) return map;
  return `${map} · ${teamLabel(a)} ${a.score}-${b.score} ${teamLabel(b)}`;
}

const DATE = new Intl.DateTimeFormat('es-ES', { day: 'numeric', month: 'short', year: 'numeric' });

/** "5 nov 2026", or '' for a missing or bad timestamp. */
export function formatFileDate(iso: string): string {
  const time = Date.parse(iso);
  return Number.isNaN(time) ? '' : DATE.format(time);
}

/** The Mis vídeos entry that plays this render MP4, so deleting the file also drops the card. */
export type LibraryVideoMatch = { id: string; loteShort: string | null };

type CardVideo = Pick<Video, 'id' | 'jobId' | 'downloadUrl' | 'variant' | 'editConfig'>;

function inLoteRender(video: CardVideo, folder: string): boolean {
  if (!isLote(video) || video.downloadUrl === undefined) return false;
  const revision = new URL(video.downloadUrl, 'http://studio.local').searchParams.get('revision');
  const render = `/jobs/${video.jobId}/renders/${video.variant ?? DEFAULT_VARIANT}`;
  return folder.endsWith(revision === null ? `${render}/videos` : `${render}/revisions/${revision}/videos`);
}

export function libraryVideoFor(videos: readonly CardVideo[], file: StorageFile): LibraryVideoMatch | null {
  if (file.jobId === undefined || (file.kind !== 'short' && file.kind !== 'full_demo')) return null;
  const { folder, name } = splitPath(file.path.replaceAll('\\', '/'));
  const short = name.endsWith('.mp4') ? name.slice(0, -'.mp4'.length) : name;
  const lote = videos.find((entry) => entry.jobId === file.jobId && inLoteRender(entry, folder));
  if (lote !== undefined) return { id: lote.id, loteShort: short };
  const suffix = `/videos/${name}`;
  const video = videos.find((entry) => entry.jobId === file.jobId && !isLote(entry) && entry.downloadUrl?.split('?')[0]?.endsWith(suffix));
  return video === undefined ? null : { id: video.id, loteShort: null };
}

/** What a bulk delete will remove, in the words the confirmation dialog shows. */
export function bulkDeleteWarning(files: readonly Pick<StorageFile, 'kind'>[]): string {
  const parts: string[] = [];
  if (files.some((file) => file.kind === 'demo')) parts.push('Los .dem elegidos se borran de tu PC.');
  if (files.some((file) => file.kind === 'studio_demo')) parts.push('Cada copia de Studio se borra con su partida, sus vídeos y sus capturas.');
  if (files.some((file) => file.kind !== 'demo' && file.kind !== 'studio_demo')) parts.push('Los vídeos elegidos se borran.');
  return parts.join(' ');
}
