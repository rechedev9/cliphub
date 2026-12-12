import test from 'node:test';
import assert from 'node:assert/strict';
import type { Play } from '../api/types.ts';
import {
  autoPickBestPlays,
  estimatedPlaySeconds,
  estimatedSelectionSeconds,
  VICTIM_REPLAY_SECONDS,
  formatClock,
  overTargetNotice,
  roundsSummary,
  selectionTimeline,
  SHORT_TARGET_SECONDS,
  switchReelSelection,
} from './short-selection.ts';

test('the over-target notice names the victim replay when it is what pushes the Short past the minute', () => {
  const base = { targetSeconds: SHORT_TARGET_SECONDS, short: true };
  assert.equal(overTargetNotice({ ...base, totalSeconds: 60, replaySeconds: 20 }), null);
  assert.match(overTargetNotice({ ...base, totalSeconds: 75, replaySeconds: 0 }) ?? '', /objetivo por 0:15/);
  assert.match(overTargetNotice({ ...base, totalSeconds: 261.4, replaySeconds: 0 }) ?? '', /3 min por 1:21/);
  assert.match(overTargetNotice({ ...base, totalSeconds: 261, replaySeconds: 0, deathReel: true }) ?? '', /Ajustar a 1 min/);
  assert.match(overTargetNotice({ ...base, totalSeconds: 180.1, replaySeconds: 0 }) ?? '', /menos de 1 s/);
  assert.doesNotMatch(overTargetNotice({ ...base, totalSeconds: 180, replaySeconds: 0 }) ?? '', /3 min/);
  assert.match(overTargetNotice({ ...base, totalSeconds: 88, replaySeconds: 35 }) ?? '', /^Pasa del minuto por la repetición desde la víctima \(\+35 s\)/);
  assert.match(overTargetNotice({ ...base, totalSeconds: 120, replaySeconds: 35 }) ?? '', /la repetición desde la víctima suma 35 s/);
  assert.equal(overTargetNotice({ targetSeconds: 180, short: false, totalSeconds: 200, replaySeconds: 0 }), 'Pasa de 3:00: quita una jugada o acepta un vídeo más largo.');
});

test('kills and deaths each keep their own selection across a switch', () => {
  const toDeaths = switchReelSelection({ kills: null, deaths: null }, { current: ['k1', 'k3'], toDeaths: true, fallback: () => ['d1'] });
  assert.deepEqual(toDeaths.selectedIds, ['d1']);
  const back = switchReelSelection(toDeaths.saved, { current: ['d1', 'd2'], toDeaths: false, fallback: () => ['k9'] });
  assert.deepEqual(back.selectedIds, ['k1', 'k3']);
  const again = switchReelSelection(back.saved, { current: ['k1'], toDeaths: true, fallback: () => ['d9'] });
  assert.deepEqual(again.selectedIds, ['d1', 'd2']);
});

function play(id: string, round: number, kills: number): Play {
  return { id, matchId: 'm', label: `R${round}`, kind: kills >= 3 ? 'highlight' : 'clean', round, kills };
}

test('estimated duration grows with kills from a fixed base', () => {
  const cases = [
    { kills: 0, want: 6 },
    { kills: 1, want: 9 },
    { kills: 3, want: 15 },
    { kills: 5, want: 21 },
  ];
  for (const { kills, want } of cases) {
    assert.equal(estimatedPlaySeconds({ kills }), want, `${kills} kills`);
  }
  assert.equal(estimatedSelectionSeconds([{ kills: 1 }, { kills: 3 }]), 24);
  assert.equal(estimatedSelectionSeconds([]), 0);
});

test('known source lengths drive auto selection and the running order', () => {
  const plays = [
    { ...play('long', 1, 5), startSeconds: 10, endSeconds: 55 },
    { ...play('short', 2, 1), startSeconds: 70, endSeconds: 85 },
    { ...play('extra', 3, 1), startSeconds: 100, endSeconds: 109 },
  ];
  const selected = autoPickBestPlays(plays);
  assert.deepEqual([...selected], ['long', 'short']);
  assert.deepEqual(selectionTimeline(plays, { selectedIds: selected }).map(({ seconds, startAt }) => ({ seconds, startAt })), [
    { seconds: 45, startAt: 0 }, { seconds: 15, startAt: 45 },
  ]);
  assert.equal(estimatedPlaySeconds({ kills: 1, startSeconds: 5, endSeconds: 4 }), 9);
});

test('fractional source durations fit an exact minute without floating-point overflow', () => {
  const plays = [8.3, 24.1, 27.6].map((seconds, index) => ({
    ...play(String(index), index + 1, 1), startSeconds: 0, endSeconds: seconds,
  }));
  const selected = autoPickBestPlays(plays);
  assert.equal(selected.size, 3);
  assert.equal(estimatedSelectionSeconds(plays), 60);
  const timeline = selectionTimeline(plays, { selectedIds: selected });
  assert.deepEqual(timeline.map((cue) => cue.startAt), [0, 8.3, 32.4]);
});

test('formatClock renders m:ss and never emits a minus sign, even at zero', () => {
  const cases = [
    { seconds: 0, want: '0:00' },
    { seconds: 47, want: '0:47' },
    { seconds: 60, want: '1:00' },
    { seconds: 75.4, want: '1:15' },
    { seconds: -3, want: '0:00' },
    { seconds: -0, want: '0:00' },
    { seconds: -0.4, want: '0:00' },
  ];
  for (const { seconds, want } of cases) {
    assert.equal(formatClock(seconds), want, String(seconds));
  }
});

test('auto pick takes the biggest frags first and never exceeds the target', () => {
  const plays = [play('a', 3, 1), play('b', 7, 5), play('c', 12, 3), play('d', 19, 4), play('e', 21, 2)];
  const picked = autoPickBestPlays(plays);
  // 5K (21s) + 4K (18s) + 3K (15s) = 54s; both the 2K (12s) and the 1K (9s) would overflow.
  assert.deepEqual([...picked].sort(), ['b', 'c', 'd']);
  const total = estimatedSelectionSeconds(plays.filter((p) => picked.has(p.id)));
  assert.ok(total <= SHORT_TARGET_SECONDS);
});

test('auto pick keeps plan order among equal kill counts', () => {
  const plays = [play('x', 1, 2), play('y', 2, 2), play('z', 3, 2)];
  const picked = autoPickBestPlays(plays, { targetSeconds: 24 });
  assert.deepEqual([...picked], ['x', 'y']);
});

test('rounds summary lists selected rounds in plan order', () => {
  assert.equal(roundsSummary([play('a', 7, 1), play('b', 12, 2), play('c', 19, 1)]), 'R7 · R12 · R19');
  assert.equal(roundsSummary([]), '');
  assert.equal(
    roundsSummary([play('a', 9, 1), play('b', 12, 1), play('c', 12, 2), play('d', 16, 1), play('e', 16, 1), play('f', 16, 1), play('g', 18, 1)]),
    'R9 · R12 ×2 · R16 ×3 · R18',
  );
});

test('auto pick always keeps the top-ranked play when nothing fits the target', () => {
  const cases: Array<{ name: string; plays: Play[]; target: number; want: string[] }> = [
    { name: 'single overlong play', plays: [play('a', 4, 9)], target: 10, want: ['a'] },
    {
      name: 'every play overruns: the biggest frag wins',
      plays: [play('a', 4, 5), play('b', 9, 7), play('c', 2, 6)],
      target: 12,
      want: ['b'],
    },
    { name: 'no plays at all', plays: [], target: 60, want: [] },
  ];
  for (const tc of cases) {
    assert.deepEqual([...autoPickBestPlays(tc.plays, { targetSeconds: tc.target })], tc.want, tc.name);
  }
});

test('selectionTimeline keeps plan order and accumulates estimated starts', () => {
  const plays: Play[] = [
    { id: 'a', matchId: 'm', label: 'a', kind: 'highlight', round: 3, kills: 2 },
    { id: 'b', matchId: 'm', label: 'b', kind: 'highlight', round: 7, kills: 5 },
    { id: 'c', matchId: 'm', label: 'c', kind: 'highlight', round: 9, kills: 1 },
  ];
  const cues = selectionTimeline(plays, { selectedIds: new Set(['c', 'a']) });
  assert.deepEqual(
    cues.map((cue) => [cue.play.id, cue.seconds, cue.startAt]),
    [
      ['a', 12, 0],
      ['c', 9, 12],
    ],
  );
  assert.deepEqual(selectionTimeline(plays, { selectedIds: new Set() }), []);
});

test('estimatedSelectionSeconds adds a slowed replay per play when asked', () => {
  const plays = [{ kills: 1 }, { kills: 3 }];
  assert.equal(estimatedSelectionSeconds(plays, { victimReplay: true }), 24 + 2 * VICTIM_REPLAY_SECONDS);
  assert.equal(estimatedSelectionSeconds(plays, { victimReplay: false }), 24);
});

test('the replay speed scales the replay estimate', () => {
  const plays = [{ kills: 1 }];
  assert.equal(estimatedSelectionSeconds(plays, { victimReplay: true, victimReplaySpeed: 0.25 }), 9 + 14);
  assert.equal(estimatedSelectionSeconds(plays, { victimReplay: true, victimReplaySpeed: 1 }), 9 + 3.5);
});

test('replay seconds skip plays the recorder cannot replay', () => {
  const plays = [{ kills: 1 }, { kills: 3, victimReplay: false }];
  assert.equal(estimatedSelectionSeconds(plays, { victimReplay: true }), 24 + VICTIM_REPLAY_SECONDS);
});

test('autoPickBestPlays counts the replays against the target', () => {
  const play = (id: string, kills: number): Play => ({ id, kills, matchId: 'm', label: id, kind: 'highlight', round: 1, startSeconds: 0, endSeconds: 20 });
  const plays = [play('a', 3), play('b', 2), play('c', 1)];
  assert.equal(autoPickBestPlays(plays).size, 3);
  assert.deepEqual([...autoPickBestPlays(plays, { victimReplay: true })], ['a', 'b']);
});

test('autoPickBestPlays never picks two players at the same moment and fills a longer target', () => {
  const ropz = { steamId: '1', name: 'ropz' };
  const b1t = { steamId: '2', name: 'b1t' };
  const plays: Play[] = [
    { ...play('ace', 1, 5), player: ropz, startSeconds: 10, endSeconds: 30 },
    { ...play('same-time', 1, 4), player: b1t, startSeconds: 20, endSeconds: 35 },
    { ...play('later', 2, 3), player: b1t, startSeconds: 100, endSeconds: 115 },
  ];
  assert.deepEqual([...autoPickBestPlays(plays)].sort(), ['ace', 'later']);
  const many = Array.from({ length: 12 }, (_, i) => play(`p${i}`, i + 1, 3));
  assert.ok(estimatedSelectionSeconds(many.filter((p) => autoPickBestPlays(many, { targetSeconds: 180 }).has(p.id))) > SHORT_TARGET_SECONDS);
});

test('autoPickBestPlays ranks by the server score before kills', () => {
  const plays = [
    { ...play('triple', 1, 3), startSeconds: 0, endSeconds: 30, score: 0.6 },
    { ...play('clutch', 2, 2), startSeconds: 40, endSeconds: 70, score: 0.8 },
    { ...play('unscored', 3, 4), startSeconds: 80, endSeconds: 110 },
  ];
  assert.deepEqual([...autoPickBestPlays(plays)], ['clutch', 'triple']);
  const old = plays.map(({ score: _score, ...rest }) => rest);
  assert.deepEqual([...autoPickBestPlays(old)], ['unscored', 'triple'], 'without scores kills decide');
});

test('autoPickBestPlays prefers personalScore over base score when present', () => {
  const play = (id: string, round: number, kills: number): Play => ({
    id,
    round,
    kills,
    matchId: 'm',
    label: id,
    kind: 'highlight',
    startSeconds: 0,
    endSeconds: 30,
  });
  const plays: Play[] = [
    { ...play('downvoted', 1, 3), score: 0.72, personalScore: 0.57 },
    { ...play('liked', 2, 2), score: 0.62, personalScore: 0.74 },
    { ...play('fallback', 3, 2), score: 0.65 },
  ];
  assert.deepEqual([...autoPickBestPlays(plays)], ['liked', 'fallback']);
});
