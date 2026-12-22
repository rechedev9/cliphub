import type { ReactNode } from 'react';
import { cn } from '@/lib/utils';
import { Button, DS_FOCUS_RING } from '@/components/ds/button';
import { OptionsPanelButton } from '@/components/ds/options-panel';
import { CaptureGateSlot, type CaptureGateControl } from './capture-gate-slot';

export function HintButton({ tone = 'neutral', onClick, children }: {
  tone?: 'neutral' | 'warning';
  onClick: () => void;
  children: ReactNode;
}): ReactNode {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        'w-fit rounded-[4px] text-left text-xs underline decoration-(--sp-hairline-strong) underline-offset-4 hover:decoration-current',
        tone === 'warning' ? 'text-(--sp-warning)' : 'text-(--sp-ink-1)',
        DS_FOCUS_RING,
      )}
    >
      {children}
    </button>
  );
}

export type ShortActionsProps = {
  label: string;
  ready: boolean;
  creating: boolean;
  hint: string | null;
  onHint?: (() => void) | undefined;
  error: string | null;
  panelOpen: boolean;
  onCustomize: () => void;
  onCreate: () => void;
  capture: CaptureGateControl;
};

export function ShortActions({ label, ready, creating, hint, onHint, error, panelOpen, onCustomize, onCreate, capture }: ShortActionsProps): ReactNode {
  return (
    <div data-slot="produce-actions" className="flex flex-col gap-2.5">
      {error ? (
        <p
          role="alert"
          className="rounded-[var(--sp-radius-control)] border border-(--sp-danger)/45 bg-(--sp-danger)/10 px-3 py-2 text-xs text-(--sp-danger)"
        >
          {error}
        </p>
      ) : null}
      {hint !== null && !creating ? (
        <div role="status" className="text-xs text-(--sp-ink-2)">
          {onHint ? <HintButton onClick={onHint}>{hint}</HintButton> : hint}
        </div>
      ) : null}
      <div className="flex flex-wrap items-end gap-2">
        <CaptureGateSlot control={capture}>
          <Button
            type="button"
            variant="primary"
            size="lg"
            disabled={!ready}
            loading={creating}
            loadingText="Preparando grabación…"
            onClick={onCreate}
            className="min-w-40 flex-1"
          >
            {label}
          </Button>
        </CaptureGateSlot>
        <OptionsPanelButton size="lg" aria-expanded={panelOpen} onClick={onCustomize} />
      </div>
    </div>
  );
}
