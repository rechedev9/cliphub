import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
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
