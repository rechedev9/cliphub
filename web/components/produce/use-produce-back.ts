'use client';

import { useCallback, useState } from 'react';
import { useRouter } from 'next/navigation';
import { toast } from 'sonner';
import { getLibraryJobDemo } from '@/lib/api/library';
import { flowHref, seriesHref, type ProduceFormat } from '@/lib/clips/routes';
import { crearHandoffError } from '@/lib/produce/crear-handoff-error';
import { crearJobFor } from '@/components/matches/open-in-crear-button';
import type { WorkspaceStepTarget } from '@/components/produce/workspace-stepper';

export type ProduceBack = WorkspaceStepTarget & { readonly label: string; readonly hint?: string };

export type ProduceBackOptions = { jobId: string; format: ProduceFormat; seriesId: string | null };

function usePlayerStep({ jobId, format }: Omit<ProduceBackOptions, 'seriesId'>): { busy: boolean; open: () => void } {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const open = useCallback(() => {
    setBusy(true);
    getLibraryJobDemo(jobId)
      .then(async (demo) =>
        demo === null
          ? flowHref(format)
          : flowHref(format, { job: await crearJobFor({ demo, format, pickPlayers: true }), from: jobId }),
      )
      .then((href) => router.push(href))
      .catch((err: unknown) => {
        const { title, description } = crearHandoffError(err);
        toast.error(title, { description });
        setBusy(false);
      });
  }, [jobId, format, router]);
  return { busy, open };
}

export function useProduceBack(options: ProduceBackOptions): {
  back: ProduceBack;
  stepTargets: readonly (WorkspaceStepTarget | null)[];
} {
  const playerStep = usePlayerStep(options);
  const { format, seriesId } = options;
  const toDemos: WorkspaceStepTarget = { href: flowHref(format) };
  if (seriesId !== null) {
    return { back: { label: 'Serie', href: seriesHref(seriesId, format) }, stepTargets: [toDemos, null] };
  }
  const toPlayer: WorkspaceStepTarget = { onSelect: playerStep.open, busy: playerStep.busy };
  return { back: { label: 'Atrás', hint: 'Volver a elegir el jugador', ...toPlayer }, stepTargets: [toDemos, toPlayer] };
}
