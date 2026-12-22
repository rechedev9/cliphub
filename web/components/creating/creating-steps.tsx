import { type ReactNode } from 'react';
import { Check } from 'lucide-react';
import { cn } from '@/lib/utils';

export function CreatingSteps({ labels, current }: { labels: readonly string[]; current: number }): ReactNode {
  return (
    <ol className="grid grid-cols-3 gap-3">
      {labels.map((label, index) => (
        <li
          key={label}
          aria-current={index === current ? 'step' : undefined}
          className={cn(
            'flex flex-col items-center gap-2 rounded-[var(--sp-radius-card)] border px-3 py-6',
            index === current ? 'border-(--sp-brand-pulse) text-(--sp-ink-1)' : 'border-(--sp-hairline) text-(--sp-ink-3)',
          )}
        >
          <span aria-hidden className="grid size-10 place-items-center rounded-full border border-current font-mono text-base">
            {index < current ? <Check className="size-5" /> : index + 1}
          </span>
          <span className="text-lg font-semibold">{label}</span>
        </li>
      ))}
    </ol>
  );
}
