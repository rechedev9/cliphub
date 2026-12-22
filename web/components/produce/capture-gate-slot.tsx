'use client';

import { useState, type ReactNode } from 'react';
import Link from 'next/link';
import { toast } from 'sonner';
import { STORAGE_HREF } from '@/lib/clips/routes';
import { getDesktopSettingsBridge } from '@/lib/desktop-settings';
import { currentEdition } from '@/lib/edition-routes';
import { captureGate, type CaptureFix, type CaptureGate, type CaptureWarning } from '@/lib/produce/capture-gate';
import { useCapturePreflight } from '@/lib/studio-query/use-capture-preflight';
import { cn } from '@/lib/utils';
import { useStudioActivity } from '@/components/providers/studio-activity-provider';
import { Button, DS_FOCUS_RING } from '@/components/ds/button';

const FIX_LABELS: Record<CaptureFix, string> = {
  'locate-cs2': 'Buscar CS2',
  'open-steam': 'Abrir Steam',
  'restart-studio': 'Reiniciar Studio',
  recheck: 'Volver a comprobar',
};

function fixError(code: unknown): string | null {
  if (code === 'not-cs2') return 'Ese archivo no es cs2.exe.';
  if (code === 'open-steam') return 'No se pudo abrir Steam.';
  return typeof code === 'string' ? 'No se pudo aplicar el arreglo.' : null;
}

export type CaptureGateControl = {
  readonly gate: CaptureGate;
  readonly fixing: boolean;
  readonly onFix: (fix: CaptureFix) => void;
};

export function useCaptureGate({
  jobId,
  captureNeeded,
  hideDiskWarning,
}: {
  readonly jobId: string;
  readonly captureNeeded: boolean;
  readonly hideDiskWarning: boolean;
}): CaptureGateControl {
  const isDesktop = currentEdition() === 'desktop';
  const preflight = useCapturePreflight({ jobId, enabled: isDesktop });
  const recording = useStudioActivity().jobs.some((job) => job.stage === 'recording');
  const [busy, setBusy] = useState(false);

  async function fix(kind: CaptureFix): Promise<void> {
    setBusy(true);
    try {
      const bridge = getDesktopSettingsBridge();
      if (kind !== 'recheck' && bridge?.fixCapture) {
        const reply = await bridge.fixCapture(kind);
        const error = fixError(typeof reply === 'object' && reply !== null && 'error' in reply ? reply.error : null);
        if (error !== null) toast.error(error);
      }
      await preflight.refetch();
    } finally {
      setBusy(false);
    }
  }

  return {
    gate: captureGate({
      report: preflight.data,
      checking: isDesktop && preflight.isPending,
      captureNeeded: isDesktop && captureNeeded,
      recording,
      hideDiskWarning,
    }),
    fixing: busy,
    onFix: (kind) => void fix(kind),
  };
}

function Detail({ warning, fixing, onFix }: {
  readonly warning: CaptureWarning;
  readonly fixing: boolean;
  readonly onFix: (fix: CaptureFix) => void;
}): ReactNode {
  return (
    <details className="min-w-0 text-xs text-(--sp-ink-2)">
      <summary className={cn('cursor-pointer truncate text-(--sp-warning)', DS_FOCUS_RING)}>{warning.sentence}</summary>
      <p className="pt-1 leading-relaxed wrap-anywhere">{warning.detail}</p>
      {warning.code === 'cs2_updated_since_boot' ? (
        <Button type="button" variant="secondary" size="sm" loading={fixing} onClick={() => onFix('restart-studio')}>
          {FIX_LABELS['restart-studio']}
        </Button>
      ) : null}
      {warning.code === 'low_disk_space' ? (
        <Link href={STORAGE_HREF} className={cn('text-(--sp-ink-1) underline underline-offset-4', DS_FOCUS_RING)}>
          Abrir Almacenamiento
        </Link>
      ) : null}
    </details>
  );
}

export function CaptureGateSlot({
  control,
  children,
}: {
  readonly control: CaptureGateControl;
  readonly children: ReactNode;
}): ReactNode {
  const { gate, fixing, onFix } = control;
  if (gate.state === 'checking') {
    return (
      <Button type="button" variant="primary" size="lg" disabled className="min-w-40 flex-1">
        Comprobando este PC…
      </Button>
    );
  }
  return (
    <div className="flex min-w-40 flex-1 flex-col gap-1.5">
      {gate.warnings.map((warning) => (
        <Detail key={warning.code} warning={warning} fixing={fixing} onFix={onFix} />
      ))}
      {gate.state === 'ready' ? (
        <div className="flex justify-end">{children}</div>
      ) : (
        <div role="alert" className="flex flex-col gap-1.5">
          <p className="text-[13px] font-semibold text-(--sp-ink-1)">{gate.blocker.sentence}</p>
          <details className="text-xs text-(--sp-ink-2)">
            <summary className={cn('cursor-pointer', DS_FOCUS_RING)}>Detalle técnico</summary>
            <p className="pt-1 leading-relaxed wrap-anywhere">{gate.blocker.detail}</p>
          </details>
          <Button
            type="button"
            variant="primary"
            size="lg"
            loading={fixing}
            loadingText="Comprobando…"
            onClick={() => onFix(gate.blocker.fix)}
          >
            {FIX_LABELS[gate.blocker.fix]}
          </Button>
        </div>
      )}
    </div>
  );
}
