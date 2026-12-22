import type { ReactNode } from 'react';
import { audioDefectLines } from '@/lib/audio-defects';
import { cn } from '@/lib/utils';

export type AudioDefectListProps = {
  warnings: readonly string[];
  className?: string;
};

export function AudioDefectList({ warnings, className }: AudioDefectListProps): ReactNode {
  const lines = audioDefectLines(warnings);
  if (lines.length === 0) return null;
  return (
    <ul className={cn('flex max-h-32 list-disc flex-col gap-1 overflow-y-auto pl-5 text-body-sm text-warning', className)}>
      {lines.map((line, index) => <li key={`${index}:${line}`}>{line}</li>)}
    </ul>
  );
}
