import { jobFailureTitle, parseFailureReason, type FailureReason } from '../api/failure-reason.ts';
import type { StudioDraftEntry } from '../studio-query/drafts.ts';

export const MATCH_TILE = { minWidth: 248, height: 192, gap: 14 } as const;

const MIN_SLOTS = 2;

export type TileArea = { readonly width: number; readonly height: number };

export function tilesThatFit({ width, height }: TileArea): number {
  const columns = Math.max(1, Math.floor((width + MATCH_TILE.gap) / (MATCH_TILE.minWidth + MATCH_TILE.gap)));
  const rows = Math.max(1, Math.floor((height + MATCH_TILE.gap) / (MATCH_TILE.height + MATCH_TILE.gap)));
  return Math.max(MIN_SLOTS, columns * rows);
}

export type TileWindow = { readonly overflow: boolean; readonly shown: number };

export function tileWindow({ total, slots, expanded }: { total: number; slots: number; expanded: boolean }): TileWindow {
  const overflow = total + 1 > slots;
  return { overflow, shown: overflow && !expanded ? slots - 1 : total };
}

const DAMAGED: Partial<Record<FailureReason['kind'], { title: string; hint: string }>> = {
  'truncated-demo': { title: 'Demo incompleta', hint: 'Descárgala entera y vuelve a añadirla.' },
  'pov-demo': { title: 'Demo grabada desde un jugador', hint: 'Usa la demo GOTV de la partida.' },
  'demo-incompatible': { title: 'Demo de un CS2 antiguo', hint: 'Usa una demo posterior al último parche.' },
  'unplayable-start': { title: 'CS2 no puede abrir esta demo', hint: 'Usa otra demo.' },
};

export type TileFailure = {
  readonly title: string;
  readonly hint: string;
  readonly message: string;
  readonly retryMessage: string;
  readonly demoUsable: boolean;
};

export function tileFailure(reason: string | undefined): TileFailure {
  const { kind, message } = parseFailureReason(reason, { job: true });
  const damaged = DAMAGED[kind];
  if (damaged !== undefined) return { ...damaged, message, retryMessage: message, demoUsable: false };
  const title = jobFailureTitle(reason);
  if (kind === 'generic') {
    const hint = 'Vuelve a probar. Si se repite, usa otra demo.';
    return { title, hint, message, retryMessage: message, demoUsable: true };
  }
  const retryMessage = parseFailureReason(reason).message;
  return { title, hint: 'La demo está bien: vuelve a probar.', message, retryMessage, demoUsable: true };
}

export function draftsByRow(
  rows: readonly { readonly jobIds: readonly string[] }[],
  drafts: readonly StudioDraftEntry[],
): Map<string, StudioDraftEntry[]> {
  const out = new Map<string, StudioDraftEntry[]>();
  for (const { jobIds } of rows) {
    const [key] = jobIds;
    const own = drafts.filter((draft) => jobIds.includes(draft.id));
    if (key !== undefined && own.length > 0) out.set(key, own);
  }
  return out;
}
