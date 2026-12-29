'use client';

import Link from 'next/link';
import { useEffect, useState, type ReactNode } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Button, DS_FOCUS_RING } from '@/components/ds/button';
import { Select } from '@/components/ds/select';
import { Surface } from '@/components/ds/surface';
import { cinematicVideoUrl } from '@/lib/api/cinematic-videos';
import { humanErrorText } from '@/lib/human-error';
import { CINEMATIC_ERRORS, type CinematicOptions, type CinematicPlan } from '@/lib/produce/cinematic';
import {
  CINEMATIC_PHASE_LABEL,
  CINEMATIC_PHASES,
  cancelCinematic,
  cinematicFailure,
  cinematicStretches,
  fetchCinematicRun,
  startCinematic,
  type CinematicStretch,
} from '@/lib/produce/cinematic-run';
import { studioQueryKeys } from '@/lib/studio-query/query-keys';
import { cn } from '@/lib/utils';

type UseCinematicRunOptions = {
  jobId: string;
  options: CinematicOptions;
  round: number | null;
  plan: CinematicPlan | undefined;
};

export function useCinematicRun({ jobId, options, round, plan }: UseCinematicRunOptions) {
  const client = useQueryClient();
  const key = studioQueryKeys.demos.cinematicRun(jobId);
  const query = useQuery({
    queryKey: key,
    queryFn: ({ signal }) => fetchCinematicRun(jobId, signal),
    refetchInterval: (current) => (current.state.data?.active ? 1500 : false),
  });
  const run = query.data;
  const start = useMutation({
    mutationFn: (stretch?: CinematicStretch) => startCinematic(jobId, { ...options, round }, stretch),
    onSuccess: (state) => client.setQueryData(key, state),
  });
  const cancel = useMutation({
    mutationFn: () => cancelCinematic(jobId),
    onSettled: () => client.invalidateQueries({ queryKey: key }),
  });
  const video = run?.videos.find((candidate) => candidate.round === round);
  const active = run?.active === true;
  const [chosen, setChosen] = useState(0);
  const stretches = plan && plan.round === round ? cinematicStretches(plan) : [];
  const stretch = stretches[chosen] ?? stretches[0];
  const recorded = round !== null && run?.recorded.includes(round) === true;
  const preview = run?.preview?.round === round ? run?.preview : null;

  useEffect(() => {
    if (video?.createdAt) void client.invalidateQueries({ queryKey: studioQueryKeys.videos.list() });
  }, [client, video?.createdAt]);

  const failed = run?.failed === true && run.round === round && !active;
  const previewing = active && run?.isPreview === true;
  const step = run?.phase ? CINEMATIC_PHASES.indexOf(run.phase) : -1;
  return {
    run,
    video,
    active,
    failed,
    previewing,
    step,
    stretches,
    stretch,
    chosen,
    setChosen,
    recorded,
    preview,
    start,
    cancel,
  };
}

type CinematicMediaProps = {
  jobId: string;
  active: boolean;
  video: { round: number; createdAt: string } | undefined;
  preview: { round: number; createdAt: string } | null;
};

export function CinematicMedia({ jobId, active, video, preview }: CinematicMediaProps): ReactNode {
  if (active) return null;
  return (
    <>
      {video ? (
        <Surface className="flex flex-col gap-3 p-4">
          <video
            controls
            preload="metadata"
            className="aspect-video w-full rounded-[var(--sp-radius-control)]"
            src={`${cinematicVideoUrl(jobId, video.round)}?v=${encodeURIComponent(video.createdAt)}`}
          />
        </Surface>
      ) : null}
      {preview ? (
        <Surface className="flex flex-col gap-2 p-4">
          <h2 className="text-[15px] font-semibold text-(--sp-ink-1)">Vista previa</h2>
          <video
            controls
            preload="metadata"
            className="aspect-video w-full rounded-[var(--sp-radius-control)]"
            src={`/api/demos/${encodeURIComponent(jobId)}/cinematic/preview?v=${encodeURIComponent(preview.createdAt)}`}
          />
        </Surface>
      ) : null}
    </>
  );
}

type CinematicActionsProps = {
  planState: 'loading' | 'error' | 'ready';
  round: number | null;
  control: ReturnType<typeof useCinematicRun>;
};

export function CinematicActions({ planState, round, control }: CinematicActionsProps): ReactNode {
  const { run, video, active, failed, previewing, step, stretches, stretch, chosen, setChosen, recorded, start, cancel } = control;
  const failure = failed ? cinematicFailure(run?.error ?? '', run?.isPreview === true) : null;
  let hint: string | null = null;
  if (!active && failure === null && !start.isError) {
    if (planState === 'loading') hint = 'Preparando el plan';
    else if (planState === 'error') hint = 'El plan no está disponible.';
    else hint = 'CS2 se abrirá a pantalla completa para grabar.';
  }
  const disabled = round === null || planState !== 'ready' || start.isPending;
  return (
    <div data-slot="produce-actions" className="flex flex-col gap-2.5">
      {start.isError ? (
        <p
          role="alert"
          className="rounded-[var(--sp-radius-control)] border border-(--sp-danger)/45 bg-(--sp-danger)/10 px-3 py-2 text-xs text-(--sp-danger)"
        >
          {humanErrorText({ error: start.error, lead: 'No se pudo empezar la Cinemática.', codes: CINEMATIC_ERRORS })}
        </p>
      ) : null}
      {active ? (
        <div role="status" className="flex flex-col gap-2">
          <h2 className="text-[15px] font-semibold text-(--sp-ink-1)">
            {previewing ? 'Montando la vista previa' : 'Creando la Cinemática'}
          </h2>
          {previewing ? null : (
            <ol className="flex flex-wrap gap-x-3 gap-y-1 text-[13px]">
              {CINEMATIC_PHASES.map((phase, index) => (
                <li
                  key={phase}
                  aria-current={index === step ? 'step' : undefined}
                  className={cn(index === step ? 'font-semibold text-(--sp-ink-1)' : 'text-(--sp-ink-2)', index > step && 'opacity-50')}
                >
                  {CINEMATIC_PHASE_LABEL[phase]}
                </li>
              ))}
            </ol>
          )}
          <p className="text-xs text-(--sp-ink-2)">
            {previewing ? 'Se monta con lo ya grabado, sin abrir CS2.' : 'CS2 se abre a pantalla completa para grabar. Puedes dejar esta pantalla.'}
          </p>
          <Button type="button" variant="secondary" className="self-start" disabled={cancel.isPending} onClick={() => cancel.mutate()}>
            Cancelar
          </Button>
        </div>
      ) : (
        <>
          {failure !== null ? (
            <p
              role="alert"
              className="rounded-[var(--sp-radius-control)] border border-(--sp-danger)/45 bg-(--sp-danger)/10 px-3 py-2 text-xs text-(--sp-danger)"
            >
              {failure}
            </p>
          ) : null}
          {recorded && stretch ? (
            <div className="flex flex-wrap items-end gap-2">
              <label className="flex flex-col gap-1.5 text-[13px] text-(--sp-ink-2)">
                Tramo
                <Select value={chosen} onChange={(event) => setChosen(Number(event.target.value))}>
                  {stretches.map((option, index) => (
                    <option key={option.label} value={index}>{option.label}</option>
                  ))}
                </Select>
              </label>
              <Button type="button" variant="secondary" disabled={start.isPending} onClick={() => start.mutate(stretch)}>
                Vista previa a 540p
              </Button>
            </div>
          ) : null}
          {hint !== null ? (
            <p role="status" className="text-xs text-(--sp-ink-2)">
              {hint}
            </p>
          ) : null}
          <div className="flex flex-wrap items-center gap-3">
            <Button type="button" disabled={disabled} onClick={() => start.mutate(undefined)}>
              {failed && run?.isPreview !== true ? 'Reintentar' : 'Crear Cinemática'}
            </Button>
            {video ? (
              <Link href="/mis-videos" className={cn('text-sm text-(--sp-ink-1) underline', DS_FOCUS_RING)}>
                Ver en Mis vídeos
              </Link>
            ) : null}
          </div>
        </>
      )}
    </div>
  );
}
