import { streamVariantMeta, type StreamClipRange, type StreamEditPlan } from '../api/streams.ts';
import { CREATE_FLOW_STEPS } from '../produce/create-flow.ts';
import { momentsWord, streamShortCount, type StreamShort } from './groups.ts';
import { momentsFooterHint, momentsFooterText, momentsInOrder, momentsRangeIssue } from './moments.ts';
import type { StreamPlaybackMode } from '../stream-playback.ts';

export const STREAM_STEP = { cuts: 'cuts', layout: 'layout' } as const;
export type StreamStep = (typeof STREAM_STEP)[keyof typeof STREAM_STEP];
export const STREAM_STEP_LABEL = {
  cuts: 'Elegir momentos',
  layout: 'Toca tu cara',
} as const satisfies Record<StreamStep, string>;
/** The /streams landing rail and the editor rail share these names; import is step 1. */
export const STREAM_WORKFLOW_STEPS: readonly string[] = CREATE_FLOW_STEPS.stream;
const STREAM_STEP_ORDER: readonly StreamStep[] = ['cuts', 'layout'];
function workflowEntry(step: StreamStep): { number: string; label: string } {
  const index = STREAM_STEP_ORDER.indexOf(step) + 1;
  return { number: String(index + 1), label: STREAM_WORKFLOW_STEPS[index] ?? STREAM_STEP_LABEL[step] };
}
export type StreamStepEntry = {
  key: StreamStep;
  number: string;
  label: string;
  detail: string;
  done: boolean;
  optional: boolean;
  disabled: boolean;
};
export function streamVariantNeedsFaceCrop(plan: StreamEditPlan): boolean {
  return streamVariantMeta(plan.variant).needsFaceCrop;
}
export function streamVariantLabel(plan: StreamEditPlan): string {
  return streamVariantMeta(plan.variant).label;
}
export function shortsWord(count: number): string {
  return count === 1 ? '1 Short' : `${count} Shorts`;
}
export function streamPreviewGroup(step: StreamStep, selected: StreamShort | undefined): StreamShort | undefined {
  return step === STREAM_STEP.layout && selected?.groupId ? selected : undefined;
}

export function streamEditorSteps({ plan }: { plan: StreamEditPlan }): StreamStepEntry[] {
  const faceReady = !streamVariantNeedsFaceCrop(plan) || plan.face_crop_reviewed === true;
  return [
    {
      key: 'cuts',
      ...workflowEntry('cuts'),
      detail: momentsWord(plan.clips.length),
      done: plan.clips.length > 0,
      optional: false,
      disabled: false,
    },
    {
      key: 'layout',
      ...workflowEntry('layout'),
      detail: faceReady ? streamVariantLabel(plan) : 'Toca tu cara',
      done: plan.clips.length > 0 && faceReady,
      optional: false,
      disabled: false,
    },
  ];
}
export function streamFooterLabels({
  step,
  plan,
  sourceDuration,
}: {
  step: StreamStep;
  plan: StreamEditPlan;
  sourceDuration: number;
}): { count: string; summary: string } {
  if (step === STREAM_STEP.cuts) {
    const issue = momentsRangeIssue({ clips: plan.clips, sourceDuration });
    const hint = plan.clips.length > 1
      ? `Salida · ${shortsWord(streamShortCount(plan))}. Puedes juntar o separar momentos aquí y en Personalizar.`
      : momentsFooterHint(plan.clips.length);
    return { count: momentsFooterText(plan.clips), summary: issue ?? hint };
  }
  return {
    count: plan.clips.length ? `${shortsWord(streamShortCount(plan))} · ${momentsFooterText(plan.clips)}` : momentsFooterText(plan.clips),
    summary: '',
  };
}
export function streamPlanBlocker(plan: StreamEditPlan): StreamStep | null {
  if (!plan.clips.length) return 'cuts';
  if (streamVariantNeedsFaceCrop(plan) && plan.face_crop_reviewed !== true) return 'layout';
  return null;
}

/** The source timeline's heading: what the monitor plays and, for a Short, which one of how many. */
export function streamTimelineLabel({
  mode,
  shorts,
  clipId,
  moments,
}: {
  mode: StreamPlaybackMode;
  shorts: readonly StreamShort[];
  clipId: string | null;
  moments?: readonly StreamClipRange[];
}): string {
  const units = moments ? momentsInOrder(moments).map((moment) => [moment.clip]) : shorts.map((short) => short.clips);
  const index = units.findIndex((clips) => clips.some((clip) => clip.id === clipId));
  if (mode === 'source' || index < 0) return 'Recorrer el vídeo original';
  if (moments) {
    const position = `momento ${index + 1} de ${units.length}`;
    return mode === 'sequence' ? `Todos los momentos · ahora el ${position}` : `Momento seleccionado · ${position}`;
  }
  const position = `Short ${index + 1} de ${units.length}`;
  return mode === 'sequence' ? `Todos los Shorts · ahora el ${position}` : `Short seleccionado · ${position}`;
}
