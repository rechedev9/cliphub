import type { ReactNode } from 'react';
import Link from 'next/link';
import { STORAGE_HREF } from '@/lib/clips/routes';
import { roundListLabel } from '@/lib/library/analysis-video';
import { PRODUCE_SHORT_DRAFT_RESET, PRODUCE_SHORT_DRAFT_RESTORED } from '@/lib/produce/copy';
import { horizontalGonePlays, horizontalNotice, type HorizontalDraft } from '@/lib/produce/horizontal';
import { cn } from '@/lib/utils';
import { DS_FOCUS_RING } from '@/components/ds/button';

export type ShortNoticesProps = {
  merged: { preRoll: number; plays: number; stretches: number } | null;
  focus: { rounds: readonly number[]; found: boolean; summary: boolean } | null;
  autoPov: string | null;
  editDate: string | null;
  horizontal: HorizontalDraft | null;
  needsCapture: boolean | null;
  playIds: string[];
  lowSpace: string | null;
  restored: boolean;
  busy: boolean;
  onStartOver: () => void;
};

export function ShortNotices({
  merged,
  focus,
  autoPov,
  editDate,
  horizontal,
  needsCapture,
  playIds,
  lowSpace,
  restored,
  busy,
  onStartOver,
}: ShortNoticesProps): ReactNode {
  return (
    <>
      {merged ? (
        <p role="status" className="text-xs text-(--sp-ink-2)">
          Con {merged.preRoll} s antes de cada kill, las jugadas que se solapan se unen. Tus {merged.plays} jugadas
          quedan en {merged.stretches} {merged.stretches === 1 ? 'tramo' : 'tramos'}.
        </p>
      ) : null}
      {focus ? (
        <p role="status" className="text-xs text-(--sp-ink-2)">
          {focus.found
            ? `Llegas desde el análisis: van elegidas las jugadas de ${focus.rounds.length === 1 ? 'la ronda' : 'las rondas'} ${roundListLabel(focus.rounds)}.`
            : `El jugador no hace kills en ${focus.rounds.length === 1 ? 'la ronda' : 'las rondas'} ${roundListLabel(focus.rounds)}: ${focus.summary ? 'van todas sus kills' : 'va la selección automática'}.`}
        </p>
      ) : null}
      {autoPov ? (
        <p role="status" className="text-xs text-(--sp-ink-2)">
          {autoPov}
        </p>
      ) : null}
      {editDate !== null ? (
        <p role="status" className="text-xs text-(--sp-ink-2)">
          Editas la versión del {editDate}. La que ya tienes se queda en Versiones.
          {needsCapture === false ? ' Las jugadas ya están grabadas: solo se vuelve a montar.' : null}
          {needsCapture === true ? ' Estos cambios necesitan grabar otra vez con CS2.' : null}
        </p>
      ) : null}
      {horizontal ? (
        <p
          role="status"
          className={cn(
            'text-xs',
            horizontalGonePlays({ draft: horizontal, playIds }) > 0
              ? 'text-(--sp-warning)'
              : 'text-(--sp-ink-2)',
          )}
        >
          {horizontalNotice({ draft: horizontal, needsCapture, playIds })}
        </p>
      ) : null}
      {lowSpace ? (
        <p role="status" className="text-xs text-(--sp-warning)">
          {lowSpace}{' '}
          <Link
            href={STORAGE_HREF}
            className={cn(
              'text-(--sp-ink-1) underline decoration-(--sp-hairline-strong) underline-offset-4 hover:decoration-(--sp-ink-1)',
              DS_FOCUS_RING,
            )}
          >
            Liberar espacio en Almacenamiento
          </Link>
        </p>
      ) : null}
      {restored ? (
        <p role="status" className="text-xs text-(--sp-ink-2)">
          {PRODUCE_SHORT_DRAFT_RESTORED}{' '}
          <button
            type="button"
            disabled={busy}
            onClick={onStartOver}
            className={cn(
              'text-(--sp-ink-1) underline decoration-(--sp-hairline-strong) underline-offset-4 hover:decoration-(--sp-ink-1) disabled:opacity-50',
              DS_FOCUS_RING,
            )}
          >
            {PRODUCE_SHORT_DRAFT_RESET}
          </button>
        </p>
      ) : null}
    </>
  );
}
