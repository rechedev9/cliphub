import { useEffect, useRef, type ReactNode } from 'react';
import type { SelectionState } from '@/lib/storage-files';
import { formatBytes } from '@/lib/storage';

const CHECKBOX_CLASS = 'size-4 shrink-0 cursor-pointer accent-(--sp-cta-bg)';

type SelectionProps = {
  selection: SelectionState;
  onToggle: (on: boolean) => void;
  disabled?: boolean;
};

export function SelectionCheckbox({ label, selection, onToggle, disabled }: SelectionProps & { label: string }): ReactNode {
  const ref = useRef<HTMLInputElement>(null);
  const all = selection.count > 0 && selection.count === selection.total;
  const some = selection.count > 0 && !all;
  useEffect(() => {
    if (ref.current) ref.current.indeterminate = some;
  }, [some]);
  return (
    <input
      ref={ref}
      type="checkbox"
      aria-label={label}
      checked={all}
      disabled={disabled}
      onChange={() => onToggle(!all)}
      className={CHECKBOX_CLASS}
    />
  );
}

export function SelectAll({ label, selection, onToggle, disabled }: SelectionProps & { label: string }): ReactNode {
  if (selection.total < 2) return null;
  return (
    <label className="flex h-9 cursor-pointer items-center gap-2.5 rounded-[var(--sp-radius-control)] border border-(--sp-hairline) px-3 text-[13px] font-medium text-(--sp-ink-1) transition-colors select-none hover:bg-(--sp-surface-elevated)">
      <SelectionCheckbox label={label} selection={selection} onToggle={onToggle} disabled={disabled} />
      <span>Seleccionar todo</span>
      <span className="font-mono text-xs text-(--sp-ink-3) tabular-nums">
        {selection.count > 0 ? `${selection.count}/${selection.total} · ${formatBytes(selection.bytes)}` : formatBytes(selection.totalBytes)}
      </span>
    </label>
  );
}

export function RowCheckbox({ name, checked, onToggle, disabled }: {
  name: string;
  checked: boolean;
  onToggle: () => void;
  disabled?: boolean;
}): ReactNode {
  return (
    <input
      type="checkbox"
      aria-label={`Elegir ${name}`}
      checked={checked}
      disabled={disabled}
      onChange={onToggle}
      className={CHECKBOX_CLASS}
    />
  );
}
