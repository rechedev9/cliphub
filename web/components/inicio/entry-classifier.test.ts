import assert from 'node:assert/strict';
import test from 'node:test';
import {
  classifyEntryFiles,
  classifyEntryInput,
  detectDragPayloadKind,
  resolvePortalDropTarget,
} from './entry-classifier.ts';

test('classifyEntryInput detects empty input', () => {
  assert.deepEqual(classifyEntryInput(''), { kind: 'empty' });
  assert.deepEqual(classifyEntryInput('   \t\n  '), { kind: 'empty' });
});

test('classifyEntryInput classifies Twitch, YouTube, and Kick URLs', () => {
  const twitchClip = classifyEntryInput('https://clips.twitch.tv/LuckyClutch');
  assert.equal(twitchClip.kind, 'stream-url');
  if (twitchClip.kind === 'stream-url') {
    assert.equal(twitchClip.sourceKind, 'clip');
    assert.equal(twitchClip.providerLabel, 'Twitch');
  }

  const twitchVod = classifyEntryInput('https://www.twitch.tv/videos/2233445566');
  assert.equal(twitchVod.kind, 'stream-url');
  if (twitchVod.kind === 'stream-url') {
    assert.equal(twitchVod.sourceKind, 'vod');
  }

  const youtube = classifyEntryInput('https://youtu.be/dQw4w9WgXcQ');
  assert.equal(youtube.kind, 'stream-url');
  if (youtube.kind === 'stream-url') {
    assert.equal(youtube.sourceKind, undefined);
    assert.equal(youtube.providerLabel, 'YouTube');
  }

  const kickClip = classifyEntryInput('https://kick.com/streamer/clips/clip-123');
  assert.equal(kickClip.kind, 'stream-url');
  if (kickClip.kind === 'stream-url') {
    assert.equal(kickClip.sourceKind, 'clip');
    assert.equal(kickClip.providerLabel, 'Kick · streamer');
  }
});

test('classifyEntryInput classifies Steam share codes and FACEIT URLs', () => {
  const share = classifyEntryInput('  CSGO-GADqf-jjyJ8-cSP2r-smZRo-TO2xK  ');
  assert.equal(share.kind, 'share-code');
  if (share.kind === 'share-code') {
    assert.equal(share.normalized, 'GADqfjjyJ8cSP2rsmZRoTO2xK');
  }

  const faceit = classifyEntryInput('https://www.faceit.com/en/cs2/room/1-abc-123');
  assert.equal(faceit.kind, 'faceit-url');
  if (faceit.kind === 'faceit-url') {
    assert.equal(faceit.targetHref, '/jugadores/faceit');
  }
});

test('classifyEntryInput rejects invalid URLs, malformed share codes, and unknown strings', () => {
  const badUrl = classifyEntryInput('https://example.com/watch?v=1');
  assert.equal(badUrl.kind, 'invalid');
  if (badUrl.kind === 'invalid') {
    assert.equal(badUrl.reason, 'stream-url');
  }

  const imageUrl = classifyEntryInput('https://www.twitch.tv/avatar.png');
  assert.equal(imageUrl.kind, 'invalid');
  if (imageUrl.kind === 'invalid') {
    assert.equal(imageUrl.reason, 'stream-url');
  }

  const badCode = classifyEntryInput('CSGO-short');
  assert.equal(badCode.kind, 'invalid');
  if (badCode.kind === 'invalid') {
    assert.equal(badCode.reason, 'share-code');
  }

  const randomText = classifyEntryInput('mirage');
  assert.equal(randomText.kind, 'invalid');
  if (randomText.kind === 'invalid') {
    assert.equal(randomText.reason, 'unknown');
  }
});

test('classifyEntryFiles separates demos, archives, MP4 videos, and invalid batches', () => {
  assert.deepEqual(classifyEntryFiles([]), { kind: 'empty' });
  assert.deepEqual(classifyEntryFiles([{ name: 'match.dem' }]), { kind: 'demo-files', count: 1 });
  assert.deepEqual(classifyEntryFiles([{ name: 'match.dem.zst' }, { name: 'map2.zip' }]), {
    kind: 'demo-files',
    count: 2,
  });
  assert.deepEqual(classifyEntryFiles([{ name: 'vod.mp4' }]), {
    kind: 'stream-video',
    fileName: 'vod.mp4',
  });

  const mixed = classifyEntryFiles([{ name: 'match.dem' }, { name: 'vod.mp4' }]);
  assert.equal(mixed.kind, 'invalid');

  const multiVideo = classifyEntryFiles([{ name: 'a.mp4' }, { name: 'b.mp4' }]);
  assert.equal(multiVideo.kind, 'invalid');

  const badExt = classifyEntryFiles([{ name: 'notes.txt' }]);
  assert.equal(badExt.kind, 'invalid');
});

test('resolvePortalDropTarget routes demos to Short/Demo completa and videos to Clips de stream', () => {
  const demo = classifyEntryFiles([{ name: 'inferno.dem' }]);
  assert.deepEqual(resolvePortalDropTarget('full', demo), {
    accepted: true,
    action: 'scan-demo',
    format: 'full',
  });
  assert.deepEqual(resolvePortalDropTarget('short', demo), {
    accepted: true,
    action: 'scan-demo',
    format: 'short',
  });
  assert.deepEqual(resolvePortalDropTarget('bar', demo), {
    accepted: true,
    action: 'choose-demo-format',
  });
  assert.equal(resolvePortalDropTarget('stream', demo).accepted, false);

  const video = classifyEntryFiles([{ name: 'stream.mp4' }]);
  assert.deepEqual(resolvePortalDropTarget('stream', video), {
    accepted: true,
    action: 'import-stream-file',
  });
  assert.deepEqual(resolvePortalDropTarget('bar', video), {
    accepted: true,
    action: 'import-stream-file',
  });
  assert.equal(resolvePortalDropTarget('full', video).accepted, false);
  assert.equal(resolvePortalDropTarget('short', video).accepted, false);

  const invalid = classifyEntryFiles([{ name: 'readme.pdf' }]);
  assert.equal(resolvePortalDropTarget('short', invalid).accepted, false);
});

test('detectDragPayloadKind distinguishes video drags from demo/unknown file drags', () => {
  assert.equal(detectDragPayloadKind(['text/plain']), null);
  assert.equal(detectDragPayloadKind(['Files'], [{ kind: 'file', type: '' }]), 'demo');
  assert.equal(detectDragPayloadKind(['Files'], [{ kind: 'file', type: 'video/mp4' }]), 'video');
});
