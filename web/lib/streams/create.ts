import { streamVariantMeta, type StreamEditPlan, type StreamRenderState } from '../api/streams.ts';
import { affiliateFamilyLabel, isAffiliateStyle, stylesForFamily } from '../api/types.ts';
import { clipEditIssue, streamRangesIssue } from '../clip-edit.ts';
import { streamShortCount } from './groups.ts';
import { STREAMER_NICK_RE } from './plan.ts';

export const STREAM_FIX = { moments: 'moments', face: 'face', banners: 'banners', shorts: 'shorts' } as const;
export type StreamFix = (typeof STREAM_FIX)[keyof typeof STREAM_FIX];

export type StreamCreateProblem = { fix: StreamFix; message: string; action: string };

const KEYDROP_CODE_RE = /^[A-Za-z0-9][A-Za-z0-9_-]{0,15}$/;

export function streamCreateProblem({
  plan,
  sourceDuration,
}: {
  plan: StreamEditPlan;
  sourceDuration: number;
}): StreamCreateProblem | null {
  if (!plan.clips.length) return { fix: STREAM_FIX.moments, message: 'Añade un momento para continuar.', action: 'Elegir momentos' };
  const rangeIssue = streamRangesIssue(plan.clips, sourceDuration);
  if (rangeIssue !== null) return { fix: STREAM_FIX.moments, message: rangeIssue, action: 'Corregir momentos' };
  if (streamVariantMeta(plan.variant).needsFaceCrop && plan.face_crop_reviewed !== true) {
    return { fix: STREAM_FIX.face, message: 'Toca tu cara en el vídeo para continuar.', action: 'Tocar mi cara' };
  }
  const banners = (message: string): StreamCreateProblem => ({ fix: STREAM_FIX.banners, message, action: 'Corregir el banner' });
  if (!STREAMER_NICK_RE.test(plan.streamer_banner?.nick?.trim() ?? '')) {
    return banners('El nick debe tener hasta 25 letras, números o guiones bajos.');
  }
  const family = plan.keydrop_banner?.family?.trim() ?? '';
  const style = plan.keydrop_banner?.style?.trim() ?? '';
  if (style && !isAffiliateStyle(family, style)) {
    const names = stylesForFamily(family).map((entry) => entry.label).join(', ');
    const familyName = affiliateFamilyLabel(family, style) || 'afiliado';
    return banners(`Elige un estilo ${familyName} válido (${names}).`);
  }
  const code = plan.keydrop_banner?.code?.trim() ?? '';
  if (code !== '' && !KEYDROP_CODE_RE.test(code)) {
    return banners('El código de afiliado debe tener entre 1 y 16 letras, números, guiones o guiones bajos.');
  }
  const editIssue = clipEditIssue(plan.clips);
  if (editIssue !== null) return { fix: STREAM_FIX.shorts, message: editIssue, action: 'Corregir el ajuste' };
  return null;
}

export function streamCreateLabel(plan: StreamEditPlan): string {
  const count = streamShortCount(plan);
  if (streamVariantMeta(plan.variant).landscape) return count === 1 ? 'Crear vídeo' : `Crear ${count} vídeos`;
  return count === 1 ? 'Crear Short' : `Crear ${count} Shorts`;
}

export const STREAM_CREATING_STEPS = ['Cortar', 'Montar', 'Listo'] as const;

export function streamCreatingStep(state: StreamRenderState | null): number {
  if (state?.status === 'rendered') return 2;
  return state?.status === 'rendering' && state.render_progress !== undefined ? 1 : 0;
}
