import { getBrandKit } from '@/lib/brand-kit';
import { getChannelStyle } from '@/lib/channel-style';
import { isCustomHudTheme } from '@/lib/custom-hud';
import { currentEdition } from '@/lib/edition-routes';
import {
  currentFullDemoOptions,
  isFullDemoOptions,
  withFullDemoRounds,
  type FullDemoBumperOptions,
  type FullDemoOptions,
  type FullDemoPlanEnvelope,
} from '@/lib/full-demo-plan';
import { listHudThemes } from '@/lib/hud-themes';
import { applyChannelStyleToFullDemo } from '@/lib/produce/channel-style';
import {
  availableFullDemoBumpers,
  recallFullDemoBumpers,
  rememberFullDemoBumpers,
  withRememberedBumpers,
} from '@/lib/produce/full-demo-bumper-memory';

export function fullDemoDraftKey(version: string): string {
  return 'cliphub.full-demo.draft.v1:' + version;
}

function readDraft(draftKey: string): unknown {
  try {
    const raw = localStorage.getItem(draftKey);
    const draft: unknown = raw ? JSON.parse(raw) : null;
    if (!draft || typeof draft !== 'object') return draft;
    if ('fullOptions' in draft) return draft.fullOptions;
    Reflect.deleteProperty(draft, 'draftName');
    Reflect.deleteProperty(draft, 'savedAt');
    return draft;
  } catch {
    return null;
  }
}

export async function initialFullDemoOptions({
  loaded,
  editing,
  focus,
  draftKey,
  signal,
}: {
  loaded: FullDemoPlanEnvelope;
  editing: boolean;
  focus: readonly number[] | null;
  draftKey: string;
  signal?: AbortSignal;
}): Promise<{ base: FullDemoOptions; drafted: FullDemoOptions } | null> {
  let remembered: FullDemoBumperOptions | undefined;
  if (!loaded.document) {
    const recalled = recallFullDemoBumpers();
    remembered = await availableFullDemoBumpers(recalled, signal);
    if (signal?.aborted) return null;
    if (recalled && JSON.stringify(remembered) !== JSON.stringify(recalled)) rememberFullDemoBumpers(remembered);
  }
  let saved = currentFullDemoOptions(loaded.document?.options ?? withRememberedBumpers(loaded.defaults, remembered));
  if (!loaded.document && !editing && currentEdition() === 'desktop') {
    const savedStyle = await getChannelStyle(signal).catch(() => null);
    if (signal?.aborted) return null;
    if (savedStyle?.full_demo) {
      const hudId = savedStyle.full_demo.hud_theme_id;
      const needsThemes = Boolean(hudId && hudId !== 'native' && !isCustomHudTheme(hudId));
      const [themes, kit] = await Promise.all([
        needsThemes ? listHudThemes(signal).then((res) => res.themes).catch(() => []) : Promise.resolve([]),
        getBrandKit(signal).catch(() => null),
      ]);
      if (signal?.aborted) return null;
      saved = applyChannelStyleToFullDemo({
        options: saved,
        radarAvailable: loaded.radar_available === true,
        style: savedStyle,
        customThemes: themes,
        brandKit: kit,
      });
    }
  }
  const base = focus ? withFullDemoRounds(saved, focus) : saved;
  const draft = editing ? null : readDraft(draftKey);
  return { base, drafted: isFullDemoOptions(draft) ? currentFullDemoOptions(draft) : base };
}
