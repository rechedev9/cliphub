import type { ReactNode } from 'react';

export type StageArtworkFormat = 'short' | 'full' | 'stream';

export function FormatStageArtwork({ format }: { format: StageArtworkFormat }): ReactNode {
  if (format === 'short') {
    return (
      <div
        aria-hidden
        className="relative flex size-full flex-col justify-between overflow-hidden bg-(--sp-canvas) p-4"
      >
        <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_50%_20%,rgba(255,90,31,0.16),transparent_65%)]" />
        <div className="relative flex flex-col items-center gap-2 pt-2">
          <div className="h-3.5 w-3/4 rounded-[var(--sp-radius-control)] border border-(--sp-hairline-strong) bg-(--sp-surface-elevated)" />
          <div className="h-2.5 w-1/2 rounded-[var(--sp-radius-control)] border border-(--sp-brand-pulse)/45 bg-(--sp-brand-pulse)/15" />
          <div className="h-2.5 w-2/5 rounded-[var(--sp-radius-control)] border border-(--sp-hairline) bg-(--sp-surface-card)" />
        </div>

        <div className="relative mx-auto grid size-16 place-items-center">
          <div className="absolute inset-0 rounded-full border border-(--sp-hairline-strong)" />
          <div className="absolute inset-3 rounded-full border border-(--sp-brand-pulse)/50" />
          <div className="size-1.5 rounded-full bg-(--sp-brand-pulse)" />
        </div>

        <div className="relative flex flex-col gap-2.5 pb-1">
          <div className="mx-auto h-5 w-4/5 rounded-[var(--sp-radius-control)] border border-(--sp-hairline-strong) bg-(--sp-surface-card)" />
          <div className="flex items-end justify-center gap-1">
            {[14, 22, 10, 26, 18, 28, 12, 20, 24, 15, 22, 11].map((height, idx) => (
              <span
                key={idx}
                style={{ height }}
                className="w-1.5 rounded-full bg-(--sp-brand-pulse)/55"
              />
            ))}
          </div>
          <div className="grid grid-cols-3 gap-1.5">
            <span className="h-1.5 rounded-full bg-(--sp-brand-pulse)" />
            <span className="h-1.5 rounded-full bg-(--sp-ink-1)/70" />
            <span className="h-1.5 rounded-full bg-(--sp-hairline-strong)" />
          </div>
        </div>
      </div>
    );
  }

  if (format === 'stream') {
    return (
      <div
        aria-hidden
        className="relative flex size-full flex-col justify-between overflow-hidden bg-(--sp-canvas) p-4"
      >
        <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_50%_35%,rgba(255,90,31,0.12),transparent_68%)]" />
        <div className="relative flex flex-1 items-center justify-center gap-4">
          <div className="relative flex aspect-video w-full max-w-[78%] items-center justify-center rounded-[var(--sp-radius-card)] border border-(--sp-hairline) bg-(--sp-surface-shell) p-3">
            <div className="absolute top-2.5 right-2.5 flex flex-col gap-1">
              <span className="h-2 w-16 rounded-sm border border-(--sp-brand-pulse)/50 bg-(--sp-brand-pulse)/20" />
              <span className="h-2 w-12 self-end rounded-sm border border-(--sp-hairline) bg-(--sp-surface-elevated)" />
            </div>
            <div className="flex aspect-[9/16] h-[88%] flex-col justify-between rounded-[var(--sp-radius-control)] border border-dashed border-(--sp-brand-pulse)/70 bg-(--sp-surface-card)/75 p-1.5">
              <div className="h-[36%] w-full rounded-[4px] border border-(--sp-hairline-strong) bg-(--sp-surface-elevated)" />
              <div className="h-[58%] w-full rounded-[4px] border border-(--sp-hairline) bg-(--sp-surface-shell)" />
            </div>
          </div>
        </div>

        <div className="relative flex flex-col gap-2 pt-2">
          <div className="flex h-6 items-end gap-1 rounded-[var(--sp-radius-control)] border border-(--sp-hairline) bg-(--sp-surface-card) px-2 py-1">
            {[25, 42, 30, 88, 36, 48, 92, 40, 28, 60, 35, 84, 30, 50, 74, 28, 40, 62, 30, 44].map((pct, idx) => (
              <span
                key={idx}
                style={{ height: `${pct}%` }}
                className={
                  pct > 75
                    ? 'flex-1 rounded-full bg-(--sp-brand-pulse)'
                    : 'flex-1 rounded-full bg-(--sp-ink-3)/45'
                }
              />
            ))}
          </div>
          <div className="relative h-1.5 w-full rounded-full bg-(--sp-surface-elevated)">
            <span className="absolute inset-y-0 left-[14%] w-[16%] rounded-full bg-(--sp-brand-pulse)" />
            <span className="absolute inset-y-0 left-[48%] w-[20%] rounded-full bg-(--sp-brand-pulse)" />
            <span className="absolute inset-y-0 left-[78%] w-[10%] rounded-full bg-(--sp-success)/80" />
          </div>
        </div>
      </div>
    );
  }

  return (
    <div
      aria-hidden
      className="relative flex size-full flex-col justify-between overflow-hidden bg-(--sp-canvas) p-4"
    >
      <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_50%_30%,rgba(255,90,31,0.12),transparent_68%)]" />
      <div className="relative flex items-start justify-between gap-3">
        <div className="size-14 rounded-[var(--sp-radius-control)] border border-(--sp-hairline-strong) bg-(--sp-surface-card) p-1.5">
          <div className="size-full rounded-full border border-dashed border-(--sp-hairline-strong)" />
        </div>
        <div className="flex h-6 w-48 items-center justify-center gap-2 rounded-[var(--sp-radius-control)] border border-(--sp-hairline-strong) bg-(--sp-surface-elevated) px-2">
          <span className="h-2 w-10 rounded-sm bg-(--sp-ink-2)/45" />
          <span className="size-2 rounded-full bg-(--sp-brand-pulse)" />
          <span className="h-2 w-10 rounded-sm bg-(--sp-ink-2)/45" />
        </div>
        <div className="flex flex-col gap-1">
          <span className="h-2 w-16 rounded-sm border border-(--sp-hairline) bg-(--sp-surface-card)" />
          <span className="h-2 w-12 self-end rounded-sm border border-(--sp-hairline) bg-(--sp-surface-card)" />
        </div>
      </div>

      <div className="relative flex items-end justify-between gap-4">
        <div className="h-7 w-28 rounded-[var(--sp-radius-control)] border border-(--sp-hairline) bg-(--sp-surface-card)" />
        <div className="h-14 w-24 rounded-[var(--sp-radius-control)] border border-(--sp-brand-pulse)/45 bg-(--sp-surface-elevated)" />
        <div className="h-7 w-28 rounded-[var(--sp-radius-control)] border border-(--sp-hairline) bg-(--sp-surface-card)" />
      </div>

      <div className="relative grid grid-cols-12 gap-1 pt-1">
        {Array.from({ length: 12 }, (_, idx) => {
          let segmentClass = 'h-1.5 rounded-full bg-(--sp-surface-elevated)';
          if (idx < 7) segmentClass = 'h-1.5 rounded-full bg-(--sp-ink-1)/70';
          else if (idx === 7) segmentClass = 'h-1.5 rounded-full bg-(--sp-brand-pulse)';
          return <span key={idx} className={segmentClass} />;
        })}
      </div>
    </div>
  );
}
