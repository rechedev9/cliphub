'use client';

import { useState, type ReactNode } from 'react';
import { currentEdition } from '@/lib/edition-routes';
import { getStudioRestart } from '@/lib/studio-restart';
import { Button } from '@/components/ui/button';

export function RestartStudioButton(): ReactNode {
  const [error, setError] = useState('');
  if (currentEdition() !== 'desktop' || getStudioRestart() === null) return null;
  const restart = async (): Promise<void> => {
    const bridge = getStudioRestart();
    if (bridge === null) return;
    const result = await bridge.restart();
    if (!result.ok) setError(result.error ?? 'No se pudo reiniciar Studio');
  };
  return (
    <span className="inline-flex flex-col gap-1">
      <Button type="button" size="sm" variant="outline" onClick={() => void restart()}>Reiniciar Studio</Button>
      {error !== '' ? <span className="text-meta text-fg-2">{error}</span> : null}
    </span>
  );
}
