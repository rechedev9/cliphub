import Link from 'next/link';
import type { ReactNode } from 'react';
import { ChevronDown } from 'lucide-react';
import type { Video } from '@/lib/api/types';
import { pinRenderRevision } from '@/lib/api/render-revision';
import { PRODUCE_FORMAT, produceHref } from '@/lib/clips/routes';
import { bumperSummary } from '@/lib/full-demo-plan';
import { formatRate } from '@/lib/format';
import { Surface } from '@/components/ds/surface';

const RENDER_DOCUMENTS = [
  { id: 'approved', label: 'Plan aprobado' },
  { id: 'effective', label: 'Plan efectivo' },
  { id: 'audio', label: 'Mezcla de audio' },
  { id: 'loudness', label: 'Loudness medido' },
  { id: 'delivery', label: 'Verificación del MP4' },
] as const;

const LINK_CLASS = 'text-(--sp-ink-1) underline decoration-(--sp-hairline-strong) underline-offset-4 hover:decoration-white';

export function FullDemoEvidence({ video }: { video: Video }): ReactNode {
  const snapshot = video.editConfig?.fullDemo;
  if (!snapshot || !video.jobId) return null;
  const options = snapshot.document.options;
  const complete = video.status === 'ready';

  return (
    <Surface level="z2" asChild>
      <details className="group p-4" aria-label="Detalles técnicos del render">
        <summary className="flex min-h-8 cursor-pointer list-none items-center justify-between gap-3 text-[14px] font-semibold text-(--sp-ink-1) marker:hidden">
          <span>Detalles técnicos del render</span>
          <ChevronDown aria-hidden className="size-4 text-(--sp-ink-3) transition-transform duration-150 group-open:rotate-180" />
        </summary>
        <div className="mt-3 space-y-3 border-t border-(--sp-hairline) pt-3">
          <p className="text-[13px] text-(--sp-ink-2)">
            {snapshot.document.rounds.length} rondas · voces{' '}
            {options.audio.voice.enabled ? formatRate(options.audio.voice.gain) : 'desactivadas'} · música{' '}
            {options.audio.music.enabled ? `${options.audio.music.assets.length} pistas` : 'desactivada'} · vídeos añadidos:{' '}
            {bumperSummary(options).toLowerCase()}.
          </p>
          <p className="font-mono text-xs text-(--sp-ink-3) tabular-nums">
            Plan aprobado: {snapshot.approval.approved_plan_hash.slice(0, 12)}
          </p>
          <div className="flex flex-wrap gap-x-4 gap-y-2 text-[13px] text-(--sp-ink-1)">
            <Link href={produceHref(video.jobId, PRODUCE_FORMAT.full)} className={LINK_CLASS}>
              Revisar ajustes y crear otra revisión
            </Link>
            {complete
              ? RENDER_DOCUMENTS.map((document) => (
                  <a
                    key={document.id}
                    href={pinRenderRevision(
                      `/api/demos/${video.jobId}/renders/${video.variant ?? 'gameplay-pov-60'}/full-demo/${document.id}`,
                      video.artifactRevision,
                    )}
                    target="_blank"
                    rel="noreferrer"
                    className={LINK_CLASS}
                  >
                    {document.label}
                  </a>
                ))
              : null}
          </div>
          <p className="text-xs text-(--sp-ink-3)">
            Los documentos del render muestran sus intervalos efectivos y mediciones. Reintentar conserva el plan aprobado.
          </p>
        </div>
      </details>
    </Surface>
  );
}
