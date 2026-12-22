import { reelIdentity } from './reel-identity.ts';
import { musicChoiceFromEffective, renderMatchesIntent } from './reel-reconcile.ts';
import { parseEffectiveEditConfig, parseEffectiveRenderMusic } from './render-hydration.ts';
import { renderRevisionFromPrefix } from './render-revision.ts';
import { DEFAULT_VARIANT, type ReelIntent } from './reel-store.ts';
import type { RenderView } from './status-view.ts';
import { GENERATE_WORK_ACTIVE_CODE, type Video } from './types.ts';
import { deleteVideoVersion, listVideoVersions, type VideoVersion } from './video-edit.ts';

export type ArtifactNames = { video: string; videos?: string[]; cover?: string; covers?: string[]; revision?: string; coverVersion?: string };

type RenderTarget = { jobId: string; variant: string };

export function artifactNamesOf(render: RenderView, target: RenderTarget): ArtifactNames | null {
  if (!render.videoName) return null;
  const names: ArtifactNames = { video: render.videoName, revision: renderRevisionFromPrefix(render.artifactPrefix, target.jobId, target.variant) };
  if (render.videoNames && render.videoNames.length > 1) names.videos = render.videoNames;
  const covers = render.coverNames?.length ? render.coverNames : [render.coverName].filter((name) => name !== undefined);
  const cover = render.coverName ?? covers[0];
  if (cover) {
    names.covers = covers;
    names.cover = cover;
    names.coverVersion = render.selectedCovers?.[cover]?.updatedAt;
  }
  return names;
}

function matchesIntent(intent: ReelIntent, render: RenderView): boolean {
  return renderMatchesIntent({
    intentEdit: intent.editConfig,
    renderEdit: render.editConfig,
    intentSegmentIds: intent.segmentIds,
    renderSegmentIds: render.segmentIds,
    intentMusic: { songId: intent.songId, musicVolume: intent.musicVolume, gameVolume: intent.gameVolume },
    renderMusic: musicChoiceFromEffective(render.effectiveMusic),
  });
}

function versionRender(intent: ReelIntent, version: VideoVersion): RenderView {
  const variant = intent.variant ?? DEFAULT_VARIANT;
  const samePlan = version.planId !== null && version.planId === intent.editConfig.fullDemo?.document.plan_id;
  const editConfig = samePlan ? intent.editConfig : parseEffectiveEditConfig(version.edit);
  const videoName = version.videos[0];
  return {
    status: 'ready',
    videoName,
    videoNames: version.videos,
    coverNames: editConfig?.coverStrategy === 'no-cover' ? [] : version.videos,
    artifactPrefix: `jobs/${intent.jobId}/renders/${variant}/revisions/${version.revision}`,
    segmentIds: version.segmentIds,
    editConfig,
    effectiveMusic: parseEffectiveRenderMusic(version.music),
  };
}

export class OwnRenders {
  private readonly missed = new Map<string, string>();

  async find(intent: ReelIntent, { current, since = 0 }: { current: RenderView; since?: number }): Promise<RenderView | null> {
    if (matchesIntent(intent, current)) return null;
    const seen = `${since} ${current.status} ${current.artifactPrefix ?? ''}`;
    if (this.missed.get(intent.videoId) === seen) return null;
    try {
      const versions = await listVideoVersions({ jobId: intent.jobId, variant: intent.variant ?? DEFAULT_VARIANT });
      const own = versions
        .filter((version) => Date.parse(version.createdAt) >= since)
        .map((version) => versionRender(intent, version))
        .find((render) => matchesIntent(intent, render));
      if (own) return own;
      this.missed.set(intent.videoId, seen);
      return null;
    } catch {
      return null;
    }
  }
}

export function currentVideoNames(render: RenderView, card: { jobId: string; id: string }): string[] {
  if (render.segmentIds && render.editConfig) {
    const owner = reelIdentity({ matchId: card.jobId, playIds: render.segmentIds, editConfig: render.editConfig });
    if (owner !== card.id) return [];
  }
  return render.videoNames ?? (render.videoName ? [render.videoName] : []);
}

function errorCode(error: unknown): unknown {
  return typeof error === 'object' && error !== null ? Reflect.get(error, 'code') : undefined;
}

export async function deleteSupersededRender(target: RenderTarget, video: Video | undefined, current: RenderView): Promise<boolean> {
  if (video?.status !== 'ready' || video.changePending || !video.artifactRevision) return false;
  if (renderRevisionFromPrefix(current.artifactPrefix, target.jobId, target.variant) === video.artifactRevision) return false;
  if (currentVideoNames(current, { jobId: target.jobId, id: video.id }).length > 0) return false;
  try {
    await deleteVideoVersion({ ...target, revision: video.artifactRevision });
    return true;
  } catch (error) {
    const code = errorCode(error);
    if (code === 'version_current' || (error instanceof Error && Reflect.get(error, 'status') === 404)) return false;
    if (code === GENERATE_WORK_ACTIVE_CODE) throw new Error('Espera a que termine el montaje para borrar este vídeo.');
    throw error;
  }
}
