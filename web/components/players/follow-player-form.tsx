'use client';

import type { FormEvent, ReactNode } from 'react';
import { Plus, UserSearch } from 'lucide-react';
import { Button } from '@/components/ds/button';
import { Input } from '@/components/ds/input';

export function FollowPlayerForm({ query, onQueryChange, onSubmit, disabled, busy }: {
  query: string;
  onQueryChange: (value: string) => void;
  onSubmit: (event: FormEvent<HTMLFormElement>) => void;
  disabled: boolean;
  busy: boolean;
}): ReactNode {
  return (
    <form onSubmit={onSubmit} className="flex w-full flex-col gap-2 sm:w-auto sm:flex-row sm:items-center">
      <div className="relative min-w-0 flex-1 sm:w-64">
        <UserSearch aria-hidden className="pointer-events-none absolute top-2 left-2.5 size-4 text-(--sp-ink-3)" />
        <Input
          value={query}
          onChange={(event) => onQueryChange(event.target.value)}
          placeholder="Nick o URL de FACEIT"
          aria-label="Nick o URL de FACEIT"
          className="pl-8"
          disabled={disabled || busy}
          autoComplete="off"
        />
      </div>
      <Button
        type="submit"
        variant="primary"
        size="md"
        disabled={disabled || busy || query.trim() === ''}
        loading={busy}
        loadingText="Siguiendo…"
      >
        <Plus aria-hidden />
        Seguir jugador
      </Button>
    </form>
  );
}
