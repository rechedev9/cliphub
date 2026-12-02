'use client';

import { useState, type ReactNode } from 'react';
import { currentEdition } from '@/lib/edition-routes';
import { retryJob } from '@/lib/api/retry-job';
import { Button } from '@/components/ui/button';

export function RetryMatchButton({ jobId, onRetried }: { jobId: string; onRetried?: () => void }): ReactNode {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  if (currentEdition() !== 'desktop') return null;
  const retry = async (): Promise<void> => {
    setPending(true);
    setError('');
    try {
      await retryJob(jobId);
      onRetried?.();
    } catch (err) {
      setError(err instanceof Error && err.message ? err.message : 'Studio no respondió');
      setPending(false);
    }
  };
  return (
    <span className="inline-flex min-w-0 flex-1 flex-col gap-1">
      <Button type="button" size="sm" variant="outline" disabled={pending} onClick={() => void retry()}>
        {pending ? 'Reintentando…' : 'Reintentar'}
      </Button>
      {error !== '' ? <span className="text-meta text-fg-2">{error}</span> : null}
    </span>
  );
}
