import type { Video } from './types.ts';
import type { StreamJob, StreamRenderedOutput } from './streams.ts';
import { pinCoverRevision } from './render-revision.ts';
import { warningsOfVideo } from '../audio-defects.ts';
import { isLote } from './auto-shorts.ts';
import { shortWarnings } from '../picture-defects.ts';

export const PLAYBACK_SOURCE = {
  demo: 'demo',
  stream: 'stream',
} as const;

export const PLAYBACK_REVIEW = {
  ready: 'ready',
  stale: 'stale',
} as const;

export type PlaybackSource = (typeof PLAYBACK_SOURCE)[keyof typeof PLAYBACK_SOURCE];
export type PlaybackReview = (typeof PLAYBACK_REVIEW)[keyof typeof PLAYBACK_REVIEW];
export type PlaybackFormat = '9:16' | '16:9';

/** A browser-safe reference to one immutable rendered artifact. */
export type MediaPlaybackItem = {
  id: string;
  source: PlaybackSource;
  jobId: string;
  variant: string;
  artifactName: string;
  revision: string;
  title: string;
  format: PlaybackFormat;
  durationSeconds?: number;
  posterUrl?: string;
  thumbnailDownloadUrl?: string;
  playbackUrl: string;
  review: PlaybackReview;
  warnings: string[];
};

function artifactNameFromUrl(url: string): string | null {
  const path = url.split('?', 1)[0] ?? '';
  const value = path.split('/').filter(Boolean).at(-1);
  if (!value) return null;
  try {
    const decoded = decodeURIComponent(value);
    return decoded.length <= 255 && /^[^/\\]+$/.test(decoded) ? decoded : null;
  } catch {
    return null;
  }
}

const ARTIFACT_REVISION_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function demoArtifactRevision(prefix: string | undefined): string | null {
  const revision = prefix?.split(/[\\/]/).filter(Boolean).at(-1);
  return revision && ARTIFACT_REVISION_RE.test(revision) ? revision : null;
}

function legacyDemoRevision(prefix: string | undefined, video: Video, artifactName: string): string {
  if (prefix) {
    let first = 2_166_136_261;
    let second = 2_166_136_261;
    for (let index = 0; index < prefix.length; index += 1) {
      first = Math.imul(first ^ prefix.charCodeAt(index), 16_777_619);
      second = Math.imul(second ^ prefix.charCodeAt(prefix.length - index - 1), 16_777_619);
    }
    return `legacy:${(first >>> 0).toString(16)}${(second >>> 0).toString(16)}`;
  }
  return `legacy:${video.id}:${video.createdAt}:${artifactName}`;
}

function coverVersionFromUrl(url: string | undefined): string | undefined {
  if (!url) return undefined;
  const queryIndex = url.indexOf('?');
  if (queryIndex < 0) return undefined;
  const version = new URLSearchParams(url.slice(queryIndex + 1)).get('v');
  return version && version !== '' ? version : undefined;
}

export function demoPlaybackItem(video: Video): MediaPlaybackItem | null {
  if (!video.downloadUrl) return null;
  // A video without a local job, such as a Short imported from the retired cloud, keys the player by its own id.
  const jobId = video.jobId ?? video.id;
  const variant = video.variant ?? 'viral-60-clean';
  const artifactName = artifactNameFromUrl(video.downloadUrl);
  if (artifactName === null) return null;
  const artifactRevision = demoArtifactRevision(video.reviewArtifactPrefix);
  const immutableBase = artifactRevision === null
    ? null
    : `/api/demos/${encodeURIComponent(jobId)}/renders/${encodeURIComponent(variant)}/revisions/${artifactRevision}`;
  const coverName = video.thumbnailUrl ? artifactNameFromUrl(video.thumbnailUrl) : null;
  const coverVersion = coverVersionFromUrl(video.thumbnailUrl);
  const segmentName = artifactName.replace(/\.mp4$/, '');
  const thumbnailDownloadUrl = video.jobId === undefined
    ? undefined
    : pinCoverRevision(
        `/api/demos/${encodeURIComponent(jobId)}/renders/${encodeURIComponent(variant)}/covers/${encodeURIComponent(segmentName)}/thumbnail`,
        artifactRevision ?? undefined,
        coverVersion,
      );
  return {
    id: `demo:${video.id}`,
    source: PLAYBACK_SOURCE.demo,
    jobId,
    variant,
    artifactName,
    revision: artifactRevision ?? legacyDemoRevision(video.reviewArtifactPrefix, video, artifactName),
    title: video.title,
    format: video.editConfig?.format === 'landscape-16x9' ? '16:9' : '9:16',
    posterUrl: immutableBase !== null && coverName !== null
      ? pinCoverRevision(`${immutableBase}/covers/${encodeURIComponent(coverName)}`, undefined, coverVersion)
      : video.thumbnailUrl,
    thumbnailDownloadUrl,
    playbackUrl: immutableBase === null
      ? video.downloadUrl
      : `${immutableBase}/videos/${encodeURIComponent(artifactName)}`,
    review: PLAYBACK_REVIEW.ready,
    warnings: warningsOfVideo(isLote(video) ? shortWarnings(video.warnings ?? [], segmentName) : video.warnings ?? [], segmentName),
  };
}

function browserStreamUrl(url: string): string | null {
  if (url.startsWith('/api/streams/')) return url;
  if (url.startsWith('/api/stream-jobs/')) return `/api/streams/${url.slice('/api/stream-jobs/'.length)}`;
  return null;
}

export function streamPlaybackItem(job: StreamJob, output: StreamRenderedOutput): MediaPlaybackItem | null {
  const playbackUrl = browserStreamUrl(output.video_url);
  if (playbackUrl === null || output.render_status !== 'rendered') return null;
  const posterUrl = output.cover_url ? browserStreamUrl(output.cover_url) ?? undefined : undefined;
  const review: PlaybackReview = output.stale ? PLAYBACK_REVIEW.stale : PLAYBACK_REVIEW.ready;
  return {
    id: `stream:${job.id}:${output.variant}:${output.artifact_revision}:${output.clip_id}`,
    source: PLAYBACK_SOURCE.stream,
    jobId: job.id,
    variant: output.variant,
    artifactName: output.artifact_name,
    revision: output.artifact_revision,
    title: output.title ?? job.title ?? output.clip_id,
    format: output.aspect_ratio,
    durationSeconds: output.duration_seconds,
    posterUrl,
    playbackUrl,
    review,
    warnings: output.warnings ?? [],
  };
}
