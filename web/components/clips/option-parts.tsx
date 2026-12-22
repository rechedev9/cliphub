import type { ReactNode } from 'react';
import type { EditConfig } from '@/lib/api/types';
import { cn } from '@/lib/utils';

export const CHIP_SPACING = 1.5;

export type EditOptionProps = {
  value: EditConfig;
  onChange: (next: EditConfig) => void;
  disabled: boolean;
};

export function OptionSection({ children }: { children: ReactNode }): ReactNode {
  return (
    <div className="@container/options min-w-0">
      <div className="grid min-w-0 gap-4 @[34rem]/options:grid-cols-2">{children}</div>
    </div>
  );
}

const CHOICE_HINT = { one: 'elige uno', many: 'puedes activar varios' } as const;

export function OptionBlock({ label, choice, half = false, children }: { label: string; choice?: keyof typeof CHOICE_HINT; half?: boolean; children: ReactNode }): ReactNode {
  return (
    <div className={cn('flex min-w-0 flex-col gap-2', !half && '@[34rem]/options:col-span-2')}>
      <span className="text-meta text-fg-3">
        {label}
        {choice ? <span className="text-fg-4"> · {CHOICE_HINT[choice]}</span> : null}
      </span>
      {children}
    </div>
  );
}

export function ChoiceDot(): ReactNode {
  return (
    <span aria-hidden className="grid size-3.5 shrink-0 place-items-center rounded-full border-[1.5px] border-current">
      <span className="size-1.5 rounded-full bg-current opacity-0 group-data-[state=on]/choice:opacity-100" />
    </span>
  );
}
