import test from 'node:test';
import assert from 'node:assert/strict';
import { accentsIn, cinematicNotices, cinematicPlanUrl, frameClock, parseCinematicProposal, parseCinematicSong } from './cinematic.ts';

function answer(change: Record<string, unknown> = {}): unknown {
  return {
    rounds: [{ round: 7, bajas: 2 }],
    plan: {
      options: { round: 7 },
      bpm: 120,
      output_fps: 60,
      total_frames: 600,
      planos: [{ camera: 'frontal', frame_start: 0, frame_end: 120 }, { camera: 'pov', frame_start: 120, frame_end: 600 }],
      accents: [{ frame: 120, victims: ['rival', 'otro'], count: 2 }],
      cards: [{ kind: 'closing', frame_start: 480, frame_end: 600, title: 'ACE', subtitle: '9-8' }],
      notices: [{ code: 'gap_cut', frame: 30 }, { code: 'gap_cut', frame: 90 }, { code: 'later_rule', frame: 0 }],
      ...change,
    },
  };
}

test('a plan keeps its planos, its accents and one line per known notice', () => {
  const proposal = parseCinematicProposal(answer());
  assert.ok(proposal);
  assert.deepEqual(proposal.rounds, [{ round: 7, bajas: 2 }]);
  const [entry, pov] = proposal.plan.planos;
  assert.deepEqual(accentsIn(proposal.plan, entry), [], 'an accent on the cut belongs to the plano it opens');
  assert.deepEqual(accentsIn(proposal.plan, pov).map((accent) => accent.victims), [['rival', 'otro']]);
  assert.deepEqual(cinematicNotices(proposal.plan), ['Se recorta un hueco sin bajas para no pasar de 60 segundos.']);
});

test('a covered plano says what it was going to be and why', () => {
  const at = { frame_start: 0, frame_end: 120 };
  const changes = [
    { camera: 'frontal', planned: 'frontal', cover: 'wall', mirrored: true },
    { camera: 'pov', planned: 'contraplano', cover: 'smoke' },
    { camera: 'hombro', planned: 'frontal', cover: 'no_mesh' },
    { camera: 'hombro' },
  ].map((plano) => parseCinematicProposal(answer({ planos: [{ ...plano, ...at }] }))?.plan.planos[0]?.change);
  assert.deepEqual(changes, ['Cambia de lado: lo tapa una pared', 'En lugar de contraplano: lo tapa un humo', '', '']);
});

test('a plan with a part this build cannot draw is refused whole', () => {
  for (const change of [
    { planos: [{ camera: 'dron', frame_start: 0, frame_end: 600 }] },
    { planos: [{ camera: 'pov', frame_start: 600, frame_end: 600 }] },
    { total_frames: 0 },
    { accents: null },
  ]) {
    assert.equal(parseCinematicProposal(answer(change)), null, JSON.stringify(change));
  }
  assert.equal(parseCinematicProposal(null), null);
});

test('the request leaves the round and the music to the server until the user chooses', () => {
  const options = { round: null, songId: null, intensity: 'media', cards: true, counter: false } as const;
  assert.equal(cinematicPlanUrl('job', options), '/api/demos/job/cinematic/plan?intensity=media&cards=true&counter=false');
  assert.match(cinematicPlanUrl('job', { ...options, round: 7, songId: 'pura-presion' }), /&round=7&song_id=pura-presion$/);
});

test('times round to tenths without reaching 60 seconds', () => {
  assert.equal(frameClock(0, 60), '0:00,0');
  assert.equal(frameClock(258, 60), '0:04,3');
  assert.equal(frameClock(3599, 60), '1:00,0');
});

test('the remembered song survives only when it is whole', () => {
  assert.deepEqual(parseCinematicSong('{"id":"a","title":"A"}'), { id: 'a', title: 'A' });
  for (const raw of [null, '', '{"id":"a"}', '[]']) assert.equal(parseCinematicSong(raw), null);
});
