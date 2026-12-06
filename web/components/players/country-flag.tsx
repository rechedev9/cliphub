'use client';

import { useState, type ReactNode } from 'react';
import { cn } from '@/lib/utils';
import { resolveCountryFlag } from './country-flag-state';

export function CountryFlag({ code, decorative = false, className }: {
  code: string | undefined;
  decorative?: boolean;
  className?: string;
}): ReactNode {
  const [failedCode, setFailedCode] = useState<string | null>(null);
  const state = resolveCountryFlag(code, failedCode);

  if (state.kind === 'none') return null;

  if (state.kind === 'fallback') {
    return (
      <span
        role={decorative ? undefined : 'img'}
        aria-label={decorative ? undefined : state.label}
        aria-hidden={decorative || undefined}
        title={decorative ? undefined : state.label}
        data-slot="country-flag-fallback"
        className={cn(
          'inline-flex h-[15px] w-5 shrink-0 items-center justify-center rounded-[2px] border border-border-strong bg-surface-3 font-mono text-[9px] leading-none font-semibold tracking-tight text-fg-2 uppercase',
          className,
        )}
      >
        {state.label}
      </span>
    );
  }

  return (
    <img
      key={state.code}
      src={state.src}
      alt={decorative ? '' : state.label}
      title={decorative ? undefined : state.label}
      width={20}
      height={15}
      loading="eager"
      decoding="async"
      onLoad={() => {
        if (failedCode === state.code) setFailedCode(null);
      }}
      onError={() => setFailedCode(state.code)}
      className={cn('h-[15px] w-5 shrink-0 rounded-[2px] object-cover ring-1 ring-border-subtle', className)}
    />
  );
}
