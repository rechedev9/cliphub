import test from 'node:test';
import assert from 'node:assert/strict';
import { defaultPublishTipPlatform, selectPublishTips } from './publish-tips.ts';

test('selectPublishTips prioritizes Shorts and TikTok/Reels for 9:16 videos', () => {
  assert.equal(defaultPublishTipPlatform('9:16'), 'shorts');
  const result = selectPublishTips({ format: '9:16' });

  assert.equal(result.active.platform, 'shorts');
  assert.equal(result.tabs[0]?.platform, 'shorts');
  assert.equal(result.tabs[1]?.platform, 'tiktok-reels');
  assert.equal(result.tabs[0]?.recommendedForFormat, true);
  assert.equal(result.tabs[1]?.recommendedForFormat, true);
  assert.equal(result.tabs[2]?.recommendedForFormat, false);
  assert.ok(result.active.items.some((item) => item.category === 'hook'));
  assert.ok(result.active.items.some((item) => item.category === 'retention'));
});

test('selectPublishTips prioritizes YouTube 16:9 for full demos and summaries', () => {
  assert.equal(defaultPublishTipPlatform('16:9'), 'youtube-16x9');
  const result = selectPublishTips({ format: '16:9' });

  assert.equal(result.active.platform, 'youtube-16x9');
  assert.equal(result.tabs[0]?.platform, 'youtube-16x9');
  assert.equal(result.tabs[0]?.recommendedForFormat, true);
  assert.ok(result.active.items.some((item) => item.id === 'yt-promise'));
  assert.ok(result.active.items.some((item) => item.id === 'yt-chapters'));
  assert.ok(result.active.items.some((item) => item.category === 'metrics'));
});

test('selectPublishTips switches active guide when user chooses another platform tab', () => {
  const tiktok = selectPublishTips({ format: '9:16', platform: 'tiktok-reels' });
  assert.equal(tiktok.active.platform, 'tiktok-reels');
  assert.ok(tiktok.active.items.some((item) => item.category === 'hashtags'));

  const timing = selectPublishTips({ format: '16:9', platform: 'timing-rules' });
  assert.equal(timing.active.platform, 'timing-rules');
  assert.ok(timing.active.items.some((item) => item.category === 'timing'));
  assert.ok(timing.active.items.some((item) => item.category === 'avoid'));
});
