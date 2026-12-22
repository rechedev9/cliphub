import type { StreamSourceKind } from '../../lib/api/streams.ts';
import { FACEIT_PLAYERS_HREF, type ProduceFormat } from '../../lib/clips/routes.ts';
import { checkShareCode } from '../../lib/sharecode.ts';
import { streamSourceUrlError, streamUrlKind } from '../../lib/streams/import.ts';
import { streamSourceLabel } from '../../lib/streams/plan.ts';
import { isArchiveFileName, isDemoFileName, notDemoOrArchiveError } from '../../lib/upload/demo-names.ts';

export type PortalTarget = ProduceFormat | 'stream';
export type DropZoneTarget = PortalTarget | 'bar';

export type EntryTextClassification =
  | { readonly kind: 'empty' }
  | {
      readonly kind: 'stream-url';
      readonly url: string;
      readonly sourceKind: StreamSourceKind | undefined;
      readonly providerLabel: string;
    }
  | {
      readonly kind: 'share-code';
      readonly code: string;
      readonly normalized: string;
    }
  | {
      readonly kind: 'faceit-url';
      readonly url: string;
      readonly targetHref: string;
    }
  | {
      readonly kind: 'invalid';
      readonly reason: 'stream-url' | 'share-code' | 'unknown';
      readonly message: string;
    };

export type EntryFileClassification =
  | { readonly kind: 'empty' }
  | { readonly kind: 'demo-files'; readonly count: number }
  | { readonly kind: 'stream-video'; readonly fileName: string }
  | { readonly kind: 'invalid'; readonly message: string };

export type PortalDropResolution =
  | { readonly accepted: true; readonly action: 'scan-demo'; readonly format: ProduceFormat }
  | { readonly accepted: true; readonly action: 'choose-demo-format' }
  | { readonly accepted: true; readonly action: 'import-stream-file' }
  | { readonly accepted: false; readonly message: string };

export type DragPayloadKind = 'demo' | 'video';

const VIDEO_EXT_RE = /\.(mp4|mov|mkv|webm|avi)$/i;
const SHARE_CODE_PREFIX_RE = /^csgo-/i;
const SHARE_CODE_SHAPE_RE = /^[A-Za-z0-9]{5}(?:-[A-Za-z0-9]{5}){4}$/;
const SHARE_CODE_COMPACT_RE = /^[A-Za-z0-9]{25}$/;
const FACEIT_HOSTS: ReadonlySet<string> = new Set(['faceit.com', 'www.faceit.com']);

const UNKNOWN_TEXT_HINT =
  'Pega un enlace de Twitch, YouTube o Kick, un código CSGO- o un enlace de FACEIT, o suelta un archivo .dem o .mp4.';

function isFaceitUrl(raw: string): boolean {
  try {
    const parsed = new URL(raw);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return false;
    return FACEIT_HOSTS.has(parsed.hostname.toLowerCase());
  } catch {
    return false;
  }
}

function looksLikeUrl(raw: string): boolean {
  return /^https?:\/\//i.test(raw);
}

function looksLikeShareCode(raw: string): boolean {
  const collapsed = raw.trim().replace(/\s+/g, '');
  return (
    SHARE_CODE_PREFIX_RE.test(collapsed) ||
    SHARE_CODE_SHAPE_RE.test(collapsed) ||
    SHARE_CODE_COMPACT_RE.test(collapsed)
  );
}

function isVideoFileName(name: string): boolean {
  return VIDEO_EXT_RE.test(name.trim());
}

function isDemoOrArchiveFileName(name: string): boolean {
  return isDemoFileName(name) || isArchiveFileName(name);
}

export function classifyEntryInput(raw: string): EntryTextClassification {
  const trimmed = raw.trim();
  if (trimmed === '') {
    return { kind: 'empty' };
  }

  if (looksLikeUrl(trimmed)) {
    if (isFaceitUrl(trimmed)) {
      return {
        kind: 'faceit-url',
        url: trimmed,
        targetHref: FACEIT_PLAYERS_HREF,
      };
    }
    const urlError = streamSourceUrlError(trimmed);
    if (urlError !== null) {
      return {
        kind: 'invalid',
        reason: 'stream-url',
        message: urlError,
      };
    }
    const parsed = new URL(trimmed);
    const sourceKind = streamUrlKind(parsed) ?? undefined;
    return {
      kind: 'stream-url',
      url: trimmed,
      sourceKind,
      providerLabel: streamSourceLabel(trimmed) ?? 'Stream',
    };
  }

  if (looksLikeShareCode(trimmed)) {
    const check = checkShareCode(trimmed);
    if (check.ok) {
      return {
        kind: 'share-code',
        code: trimmed,
        normalized: check.normalized,
      };
    }
    return {
      kind: 'invalid',
      reason: 'share-code',
      message: check.message,
    };
  }

  return {
    kind: 'invalid',
    reason: 'unknown',
    message: UNKNOWN_TEXT_HINT,
  };
}

export function classifyEntryFiles(files: readonly { readonly name: string }[]): EntryFileClassification {
  if (files.length === 0) {
    return { kind: 'empty' };
  }

  let demoCount = 0;
  let videoCount = 0;
  for (const file of files) {
    if (isDemoOrArchiveFileName(file.name)) {
      demoCount += 1;
      continue;
    }
    if (isVideoFileName(file.name)) {
      videoCount += 1;
      continue;
    }
    return {
      kind: 'invalid',
      message: notDemoOrArchiveError(file.name),
    };
  }

  if (demoCount > 0 && videoCount > 0) {
    return {
      kind: 'invalid',
      message: 'Suelta solo demos (.dem, .zip, .rar) o un vídeo (.mp4) por separado.',
    };
  }

  if (videoCount > 0) {
    if (videoCount > 1) {
      return {
        kind: 'invalid',
        message: 'En Clips de stream puedes importar un vídeo cada vez.',
      };
    }
    return {
      kind: 'stream-video',
      fileName: files[0].name,
    };
  }

  return {
    kind: 'demo-files',
    count: demoCount,
  };
}

export function resolvePortalDropTarget(
  target: DropZoneTarget,
  files: EntryFileClassification,
): PortalDropResolution {
  if (files.kind === 'empty') {
    return { accepted: false, message: 'No se detectaron archivos para importar.' };
  }
  if (files.kind === 'invalid') {
    return { accepted: false, message: files.message };
  }

  if (files.kind === 'demo-files') {
    if (target === 'stream') {
      return {
        accepted: false,
        message: 'Las demos .dem se preparan en Demo completa o Short.',
      };
    }
    if (target === 'bar') {
      return { accepted: true, action: 'choose-demo-format' };
    }
    return { accepted: true, action: 'scan-demo', format: target };
  }

  if (target === 'full' || target === 'short') {
    return {
      accepted: false,
      message: 'Los vídeos MP4 se importan en Clips de stream.',
    };
  }
  return { accepted: true, action: 'import-stream-file' };
}

export function detectDragPayloadKind(
  types: readonly string[],
  items?: readonly { readonly kind: string; readonly type: string }[],
): DragPayloadKind | null {
  if (!types.includes('Files')) return null;
  if (items !== undefined) {
    for (const item of items) {
      if (item.kind === 'file' && item.type.toLowerCase().startsWith('video/')) {
        return 'video';
      }
    }
  }
  return 'demo';
}
