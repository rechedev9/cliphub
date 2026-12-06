'use client';

import { useId, type ReactNode } from 'react';
import { ChevronRight } from 'lucide-react';
import { cn } from '@/lib/utils';
import { DS_FOCUS_RING } from '@/components/ds/button';
import { Select } from '@/components/ds/select';
import { Slider } from '@/components/ds/slider';
import { Surface } from '@/components/ds/surface';
import { Switch } from '@/components/ds/switch';

export function FullDemoGroup({
  title,
  note,
  children,
}: {
  title: string;
  note?: string;
  children: ReactNode;
}): ReactNode {
  const headingId = useId();
  return (
    <Surface level="z2" radius="card" aria-labelledby={headingId} className="flex min-w-0 flex-col gap-3.5 p-4">
      <div>
        <h2 id={headingId} className="text-[15px] font-semibold text-(--sp-ink-1)">
          {title}
        </h2>
        {note ? <p className="mt-1 text-xs leading-relaxed text-(--sp-ink-2)">{note}</p> : null}
      </div>
      {children}
    </Surface>
  );
}

export type FullDemoFoldProps = {
  title: string;
  value?: string;
  note?: string;
  nested?: boolean;
  children: ReactNode;
};

export function FullDemoFold({ title, value, note, nested = false, children }: FullDemoFoldProps): ReactNode {
  return (
    <details
      className={cn(
        'group/fold min-w-0',
        nested
          ? 'border-t border-(--sp-hairline) pt-1.5'
          : 'rounded-[var(--sp-radius-card)] border border-(--sp-hairline) bg-(--sp-surface-card) shadow-(--sp-rim-light-subtle)',
      )}
    >
      <summary
        className={cn(
          'flex cursor-pointer list-none items-center justify-between gap-2 [&::-webkit-details-marker]:hidden',
          nested
            ? 'min-h-10 rounded-[var(--sp-radius-control)] text-[13px] font-semibold text-(--sp-ink-1)'
            : 'min-h-12 rounded-[var(--sp-radius-card)] px-4 text-[15px] font-semibold text-(--sp-ink-1)',
          DS_FOCUS_RING,
        )}
      >
        <span className="min-w-0 flex-1 truncate">{title}</span>
        <span className="flex shrink-0 items-center gap-2">
          {value ? (
            <span className="max-w-44 truncate text-xs font-normal text-(--sp-ink-2)">{value}</span>
          ) : null}
          <ChevronRight
            aria-hidden
            className="size-4 text-(--sp-ink-3) transition-transform duration-150 group-open/fold:rotate-90"
          />
        </span>
      </summary>
      <div className={nested ? 'flex min-w-0 flex-col gap-3 pt-1 pb-1.5' : 'flex min-w-0 flex-col gap-3.5 px-4 pb-4'}>
        {note ? <p className="text-xs leading-relaxed text-(--sp-ink-2)">{note}</p> : null}
        {children}
      </div>
    </details>
  );
}

export function FullDemoPart({
  title,
  note,
  className = '',
  children,
}: {
  title: string;
  note?: string;
  className?: string;
  children: ReactNode;
}): ReactNode {
  return (
    <div className={cn('min-w-0 space-y-2 border-t border-(--sp-hairline) pt-3.5 first:border-t-0 first:pt-0', className)}>
      <div>
        <h3 className="text-[13px] font-semibold text-(--sp-ink-1)">{title}</h3>
        {note ? <p className="mt-1 text-xs leading-relaxed text-(--sp-ink-2)">{note}</p> : null}
      </div>
      {children}
    </div>
  );
}

export type FullDemoToggleProps = {
  label: string;
  value: boolean;
  disabled?: boolean;
  describedBy?: string;
  onChange: (value: boolean) => void;
};

export function FullDemoToggle({
  label,
  value,
  disabled = false,
  describedBy,
  onChange,
}: FullDemoToggleProps): ReactNode {
  const labelId = useId();
  return (
    <div className={cn('flex min-h-9 items-center justify-between gap-3 text-[13px] text-(--sp-ink-1)', disabled && 'opacity-55')}>
      <span id={labelId}>{label}</span>
      <Switch
        checked={value}
        disabled={disabled}
        aria-labelledby={labelId}
        aria-describedby={describedBy}
        onCheckedChange={onChange}
      />
    </div>
  );
}

export function FullDemoGain({
  label,
  value,
  max = 2,
  step = 0.05,
  disabled = false,
  onChange,
}: {
  label: string;
  value: number;
  max?: number;
  step?: number;
  disabled?: boolean;
  onChange: (value: number) => void;
}): ReactNode {
  const id = useId();
  const percent = Math.round(value * 100);
  return (
    <div className="flex min-w-0 items-center gap-3">
      <label htmlFor={id} className="w-24 shrink-0 text-xs text-(--sp-ink-2)">
        {label} <span className="font-mono text-(--sp-ink-1) tabular-nums">· {percent} %</span>
      </label>
      <Slider
        id={id}
        min={0}
        max={Math.round(max * 100)}
        step={Math.round(step * 100)}
        value={percent}
        disabled={disabled}
        aria-valuetext={`${percent} %`}
        onChange={(event) => onChange(Number(event.target.value) / 100)}
      />
    </div>
  );
}

export function FullDemoChoice<T extends string>({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: T;
  options: readonly { value: T; label: string }[];
  onChange: (value: T) => void;
}): ReactNode {
  const id = useId();
  return (
    <div className="space-y-1.5">
      <label className="text-xs text-(--sp-ink-2)" htmlFor={id}>
        {label}
      </label>
      <Select
        id={id}
        value={value}
        onChange={(event) => {
          const item = options.find((entry) => entry.value === event.target.value);
          if (item) onChange(item.value);
        }}
      >
        {options.map((item) => (
          <option key={item.value} value={item.value}>
            {item.label}
          </option>
        ))}
      </Select>
    </div>
  );
}
