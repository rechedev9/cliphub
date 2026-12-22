'use client';

import { useId, useLayoutEffect, useRef, type ReactElement, type ReactNode } from 'react';
import { ChevronRight, SlidersHorizontal, X } from 'lucide-react';
import { Dialog as DialogPrimitive } from 'radix-ui';
import { cn } from '@/lib/utils';
import { Button, DS_FOCUS_RING, type ButtonProps } from './button';

export type OptionsPanelProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title?: string;
  status?: ReactNode;
  children: ReactNode;
};

export function OptionsPanelButton({ children = 'Personalizar', ...props }: ButtonProps): ReactElement {
  return (
    <Button type="button" variant="secondary" aria-haspopup="dialog" {...props} data-options-panel-button="">
      <SlidersHorizontal aria-hidden />
      {children}
    </Button>
  );
}

export function OptionsPanel({
  open,
  onOpenChange,
  title = 'Personalizar',
  status,
  children,
}: OptionsPanelProps): ReactElement {
  const opener = useRef<HTMLElement | null>(null);
  const panel = useRef<HTMLDivElement>(null);
  const changeOpen = (next: boolean): void => {
    const focused = document.activeElement;
    if (!next && focused instanceof HTMLElement && panel.current?.contains(focused)) focused.blur();
    onOpenChange(next);
  };

  return (
    <DialogPrimitive.Root open={open} onOpenChange={changeOpen}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className="fixed inset-0 z-50 bg-black/35 data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:animate-in data-[state=open]:fade-in-0" />
        <DialogPrimitive.Content
          ref={panel}
          aria-describedby={undefined}
          data-slot="ds-options-panel"
          onOpenAutoFocus={(event) => {
            opener.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
            const row = panel.current?.querySelector<HTMLElement>('[data-slot="ds-option-row"] [aria-expanded="true"]');
            if (!row) return;
            event.preventDefault();
            row.focus();
          }}
          onCloseAutoFocus={(event) => {
            event.preventDefault();
            const back = opener.current?.isConnected && opener.current !== document.body
              ? opener.current
              : document.querySelector<HTMLElement>('[data-options-panel-button]');
            back?.focus();
          }}
          className={cn(
            'fixed inset-y-0 right-0 z-50 flex w-[min(35rem,calc(100vw-3rem))] flex-col border-l border-(--sp-hairline-strong) bg-(--sp-surface-card) text-(--sp-ink-1) outline-none',
            'data-[state=closed]:animate-out data-[state=closed]:slide-out-to-right data-[state=open]:animate-in data-[state=open]:slide-in-from-right',
          )}
        >
          <header className="flex shrink-0 items-center justify-between gap-3 border-b border-(--sp-hairline) py-3 pr-3 pl-5">
            <DialogPrimitive.Title className="text-[16px] font-semibold">{title}</DialogPrimitive.Title>
            <DialogPrimitive.Close asChild>
              <Button type="button" variant="ghost" size="sm">
                <X aria-hidden />
                Cerrar
              </Button>
            </DialogPrimitive.Close>
          </header>
          <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-2 py-2 [scrollbar-gutter:stable]">{children}</div>
          {status ? (
            <footer className="shrink-0 border-t border-(--sp-hairline) px-5 py-3 text-xs text-(--sp-ink-2)">{status}</footer>
          ) : null}
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}

export type OptionRowProps = {
  label: string;
  detail: ReactNode;
  unavailable?: string | undefined;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  children: ReactNode;
};

export function OptionRow({ label, detail, unavailable, open, onOpenChange, children }: OptionRowProps): ReactElement {
  const id = useId();
  const row = useRef<HTMLElement>(null);
  const header = useRef<HTMLButtonElement>(null);
  const holdsFocus = useRef(false);
  const expanded = open && unavailable === undefined;

  useLayoutEffect(() => {
    if (holdsFocus.current && document.activeElement === document.body) header.current?.focus();
  });

  useLayoutEffect(() => {
    if (!expanded) return;
    row.current?.scrollIntoView({ block: 'nearest' });
    header.current?.scrollIntoView({ block: 'nearest' });
  }, [expanded]);

  if (unavailable !== undefined) {
    return (
      <section
        data-slot="ds-option-row"
        aria-labelledby={`${id}-label`}
        className="flex flex-col gap-0.5 border-b border-(--sp-hairline) px-3 py-3 last:border-b-0"
      >
        <h3 id={`${id}-label`} className="text-[13px] font-semibold text-(--sp-ink-3)">
          {label}
        </h3>
        <p className="text-xs text-(--sp-ink-2)">{unavailable}</p>
      </section>
    );
  }

  return (
    <section
      ref={row}
      data-slot="ds-option-row"
      onFocus={() => {
        holdsFocus.current = true;
      }}
      onBlur={() => {
        holdsFocus.current = false;
      }}
      aria-labelledby={`${id}-label`}
      className="border-b border-(--sp-hairline) last:border-b-0"
    >
      <h3>
        <button
          ref={header}
          type="button"
          aria-expanded={expanded}
          aria-controls={expanded ? `${id}-content` : undefined}
          onClick={() => onOpenChange(!open)}
          className={cn(
            'flex min-h-11 w-full items-center gap-3 rounded-[var(--sp-radius-control)] px-3 py-2 text-left transition-colors duration-150 hover:bg-(--sp-surface-elevated)',
            DS_FOCUS_RING,
            'focus-visible:-outline-offset-2',
          )}
        >
          <span id={`${id}-label`} className="shrink-0 text-[13px] font-semibold text-(--sp-ink-1)">
            {label}
          </span>
          <span className="min-w-0 flex-1 text-right text-xs wrap-anywhere text-(--sp-ink-2)">{detail}</span>
          <ChevronRight
            aria-hidden
            className={cn('size-3.5 shrink-0 text-(--sp-ink-2) transition-transform duration-150', expanded && 'rotate-90')}
          />
        </button>
      </h3>
      {expanded ? (
        <div id={`${id}-content`} className="flex min-w-0 flex-col gap-3 px-3 pt-1 pb-4">
          {children}
        </div>
      ) : null}
    </section>
  );
}
