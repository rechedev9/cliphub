import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  enrichHookVariantsWithPublications,
  extractYouTubeVideoId,
  findMatchingPublication,
  parseTagsText,
  parseVideoPublication,
  parseYouTubeStatus,
  publicationTargetForVideo,
} from './publications.ts';

test('extractYouTubeVideoId parses watch, shorts, and youtu.be URLs and rejects invalid ones', () => {
  assert.equal(extractYouTubeVideoId('https://www.youtube.com/watch?v=dQw4w9WgXcQ'), 'dQw4w9WgXcQ');
  assert.equal(extractYouTubeVideoId('https://youtu.be/dQw4w9WgXcQ?t=12'), 'dQw4w9WgXcQ');
  assert.equal(extractYouTubeVideoId('https://www.youtube.com/shorts/abc_123-XYZ'), 'abc_123-XYZ');
  assert.equal(extractYouTubeVideoId('youtube.com/live/dQw4w9WgXcQ'), 'dQw4w9WgXcQ');
  assert.equal(extractYouTubeVideoId('https://vimeo.com/123456'), null);
  assert.equal(extractYouTubeVideoId('https://www.youtube.com/channel/UC12345'), null);
  assert.equal(extractYouTubeVideoId(''), null);
});

test('publicationTargetForVideo and findMatchingPublication resolve single, revisioned, and lote shorts', () => {
  const rev = '11111111-1111-4111-8111-111111111111';
  const target = publicationTargetForVideo({
    video: {
      id: 'job-1__seg-1',
      jobId: 'job-1',
      variant: 'viral-60-clean',
      reviewArtifactPrefix: `jobs/job-1/renders/viral-60-clean/revisions/${rev}`,
    },
    short: 'play-01.mp4',
  });
  assert.deepEqual(target, {
    jobId: 'job-1',
    variant: 'viral-60-clean',
    revision: rev,
    segmentId: 'play-01.mp4',
  });

  const parsed = parseVideoPublication({
    id: 'pub-1',
    job_id: 'job-1',
    variant: 'viral-60-clean',
    revision: rev,
    segment_id: 'play-01.mp4',
    platform: 'youtube',
    remote_id: 'dQw4w9WgXcQ',
    url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
    title: 'Ace en Mirage',
    description: 'Desc',
    tags: ['cs2', 'mirage'],
    status: 'published',
    view_count: 1500,
    avg_view_percentage: 62.5,
    created_at: '2026-12-08T18:00:00Z',
    updated_at: '2026-12-08T18:05:00Z',
  });
  assert.ok(parsed);
  assert.equal(findMatchingPublication([parsed], target)?.id, 'pub-1');
  assert.equal(findMatchingPublication([parsed], { ...target, segmentId: 'play-02.mp4' }), null);
});

test('parseTagsText deduplicates case-insensitively and parseYouTubeStatus reads status', () => {
  assert.deepEqual(parseTagsText('cs2, Mirage, CS2\nace'), ['cs2', 'Mirage', 'ace']);
  const status = parseYouTubeStatus({
    connected: true,
    connecting: false,
    client_id_configured: true,
    client_id_source: 'settings',
    channel_title: 'RecheCS',
    scopes: ['https://www.googleapis.com/auth/youtube.readonly'],
  });
  assert.equal(status?.connected, true);
  assert.equal(status?.channelTitle, 'RecheCS');
});

test('enrichHookVariantsWithPublications attaches published YouTube views and retention per hook variant', () => {
  const rev = '22222222-2222-4222-8222-222222222222';
  const pubBestKill = parseVideoPublication({
    id: 'pub-best-kill',
    job_id: 'job-2',
    variant: 'viral-60-clean',
    revision: rev,
    segment_id: 'hook-best_kill',
    platform: 'youtube',
    remote_id: 'dQw4w9WgXcQ',
    url: 'https://www.youtube.com/shorts/dQw4w9WgXcQ',
    title: 'Hook best kill',
    description: '',
    tags: [],
    status: 'published',
    view_count: 3400,
    avg_view_percentage: 84.5,
    created_at: '2026-12-08T18:00:00Z',
    updated_at: '2026-12-08T18:05:00Z',
  });
  assert.ok(pubBestKill);
  const enriched = enrichHookVariantsWithPublications({
    video: {
      id: 'job-2',
      jobId: 'job-2',
      variant: 'viral-60-clean',
      reviewArtifactPrefix: `jobs/job-2/renders/viral-60-clean/revisions/${rev}`,
      hookVariants: [
        { mode: 'none', name: 'hook-none', url: '/none.mp4' },
        { mode: 'best_kill', name: 'hook-best_kill', url: '/best.mp4' },
      ],
    },
    publications: [pubBestKill],
  });
  assert.equal(enriched[0]?.stats, undefined);
  assert.deepEqual(enriched[1]?.stats, { viewCount: 3400, avgViewPercentage: 84.5 });
});
