'use client';

import { useEffect, useState, type ReactElement } from 'react';
import Link from 'next/link';
import { RotateCcw, TriangleAlert } from 'lucide-react';
import { Button as DsButton } from '@/components/ds/button';
import { Surface } from '@/components/ds/surface';
import { Button } from '@/components/ui/button';
import { writeClipboardText } from '@/lib/clipboard-write';
import { RESULTS_HREF } from '@/lib/clips/routes';
import { recordRendererError } from '@/lib/desktop-telemetry';
import { currentEdition } from '@/lib/edition-routes';

export type RouteErrorProps = { error: Error & { digest?: string }; reset: () => void };

type Diagnostics = { text: string; copyLabel: string; copy: () => void };

const COPY_LABEL = { idle: 'Copiar diagnóstico', copied: 'Diagnóstico copiado', failed: 'No se pudo copiar' } as const;

function useDiagnostics(error: RouteErrorProps['error']): Diagnostics {
  const [copy, setCopy] = useState<keyof typeof COPY_LABEL>('idle');
  const [path, setPath] = useState('');

  useEffect(() => {
    console.error('[cliphub] route error', error);
    recordRendererError('route.error', error);
    setPath(window.location.pathname);
  }, [error]);

  const text = [`mensaje: ${error.message}`, error.digest === undefined ? null : `digest: ${error.digest}`, `ruta: ${path}`]
    .filter((line) => line !== null)
    .join('\n');

  return {
    text,
    copyLabel: COPY_LABEL[copy],
    copy: () => void writeClipboardText(text).then(
      () => setCopy('copied'),
      () => setCopy('failed'),
    ),
  };
}

export function RouteError(props: RouteErrorProps): ReactElement {
  return currentEdition() === 'desktop' ? <DesktopRouteError {...props} /> : <WebRouteError {...props} />;
}

function DesktopRouteError({ error, reset }: RouteErrorProps): ReactElement {
  const diagnostics = useDiagnostics(error);
  return (
    <div className="flex min-h-[60svh] items-center justify-center p-6">
      <Surface level="z2" role="alert" className="flex w-full max-w-[36rem] flex-col gap-5 p-6">
        <div className="flex items-start gap-3.5">
          <span className="grid size-9 shrink-0 place-items-center rounded-[var(--sp-radius-control)] border border-(--sp-danger)/40 bg-(--sp-danger)/12 text-(--sp-danger)">
            <TriangleAlert className="size-4" aria-hidden />
          </span>
          <div className="min-w-0">
            <h1 className="text-base font-semibold text-(--sp-ink-1)">Esta pantalla se ha caído</h1>
            <p className="mt-1.5 text-[13px] leading-relaxed text-(--sp-ink-2)">
              El resto de Studio sigue funcionando y tus capturas y renders siguen en marcha. Reintenta o vuelve a Mis vídeos.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <DsButton type="button" onClick={reset}>
            <RotateCcw aria-hidden />
            Reintentar
          </DsButton>
          <DsButton asChild variant="secondary">
            <Link href={RESULTS_HREF}>Volver a Mis vídeos</Link>
          </DsButton>
        </div>

        <details className="text-xs text-(--sp-ink-3)">
          <summary className="cursor-pointer select-none hover:text-(--sp-ink-2)">Detalles técnicos</summary>
          <pre className="mt-2 max-h-40 overflow-auto rounded-[var(--sp-radius-control)] border border-(--sp-hairline) bg-(--sp-canvas) p-3 font-mono text-(--sp-ink-2)">
            {diagnostics.text}
          </pre>
          <DsButton type="button" variant="ghost" size="sm" className="mt-2" onClick={diagnostics.copy}>
            {diagnostics.copyLabel}
          </DsButton>
        </details>
      </Surface>
    </div>
  );
}

function WebRouteError({ error, reset }: RouteErrorProps): ReactElement {
  const diagnostics = useDiagnostics(error);
  return (
    <div className="flex min-h-[60svh] items-center">
      <section role="alert" className="studio-panel studio-panel-raised flex w-full max-w-[42rem] flex-col gap-5 p-7">
        <div className="flex items-start gap-4">
          <span className="grid size-11 shrink-0 place-items-center rounded-md border border-destructive/45 bg-destructive/10 text-destructive">
            <TriangleAlert className="size-5" aria-hidden />
          </span>
          <div className="min-w-0">
            <h1 className="font-display text-title font-bold text-fg-1">Esta pantalla se ha caído</h1>
            <p className="mt-2 text-body text-fg-2">No se ha perdido nada de tu equipo. Reintenta o vuelve al inicio.</p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <Button type="button" onClick={reset}>
            <RotateCcw aria-hidden />
            Reintentar
          </Button>
          <Button asChild variant="outline">
            <Link href="/">Volver al inicio</Link>
          </Button>
        </div>

        <details className="text-meta text-fg-3">
          <summary className="cursor-pointer select-none hover:text-fg-2">Detalles técnicos</summary>
          <pre className="mt-2 max-h-40 overflow-auto rounded-md border border-border bg-surface-0 p-3 font-mono tracking-normal text-fg-2">
            {diagnostics.text}
          </pre>
          <Button type="button" variant="ghost" size="sm" className="mt-2" onClick={diagnostics.copy}>
            {diagnostics.copyLabel}
          </Button>
        </details>
      </section>
    </div>
  );
}
