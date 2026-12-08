import assert from 'node:assert/strict';
import test from 'node:test';
import type { FaceitMatchDetails } from '../../faceit/types.ts';
import { DEFAULT_SETTINGS } from '../../storage/settings.ts';
import {
  buildStudioMatchUrl,
  isFinishedCs2Match,
  shouldShowStudioBridge,
} from './studio-bridge.ts';

const VALID_ROOM = '1-63c8199e-efe6-44b2-b2ba-be93c6570a90';

function makeMatch(overrides: Partial<FaceitMatchDetails> = {}): FaceitMatchDetails {
  return {
    id: VALID_ROOM,
    game: 'cs2',
    region: 'EU',
    status: 'FINISHED',
    teams: {
      faction1: { id: 'f1', name: 'Team 1', leader: 'p1', roster: [] },
      faction2: { id: 'f2', name: 'Team 2', leader: 'p2', roster: [] },
    },
    ...overrides,
  };
}

test('isFinishedCs2Match only accepts FINISHED CS2 matches', () => {
  assert.equal(isFinishedCs2Match(makeMatch({ status: 'FINISHED' })), true);
  assert.equal(isFinishedCs2Match(makeMatch({ status: 'finished' })), true);
  assert.equal(isFinishedCs2Match(makeMatch({ status: '', state: 'FINISHED' })), true);

  for (const status of ['VOTING', 'ONGOING', 'LIVE', 'READY', 'CONFIGURING', 'CANCELLED', 'ABORTED']) {
    assert.equal(isFinishedCs2Match(makeMatch({ status })), false, status);
  }
  assert.equal(isFinishedCs2Match(makeMatch({ game: 'csgo', status: 'FINISHED' })), false);
  assert.equal(isFinishedCs2Match(null), false);
});

test('buildStudioMatchUrl validates FACEIT room ids strictly', () => {
  assert.equal(buildStudioMatchUrl(VALID_ROOM), `socialpro://faceit-match/${VALID_ROOM}`);
  assert.equal(buildStudioMatchUrl(` ${VALID_ROOM} `), `socialpro://faceit-match/${VALID_ROOM}`);
  assert.equal(buildStudioMatchUrl('../evil'), null);
  assert.equal(buildStudioMatchUrl(`${VALID_ROOM}?next=bad`), null);
  assert.equal(buildStudioMatchUrl(''), null);
});

test('shouldShowStudioBridge requires opt-in setting, extension enabled, and FINISHED status', () => {
  const finished = makeMatch({ status: 'FINISHED' });
  const ongoing = makeMatch({ status: 'ONGOING' });

  assert.equal(shouldShowStudioBridge({ match: finished, settings: DEFAULT_SETTINGS }), false);
  assert.equal(
    shouldShowStudioBridge({
      match: finished,
      settings: {
        ...DEFAULT_SETTINGS,
        enabled: true,
        features: { ...DEFAULT_SETTINGS.features, studioBridgeEnabled: true },
      },
    }),
    true,
  );
  assert.equal(
    shouldShowStudioBridge({
      match: ongoing,
      settings: {
        ...DEFAULT_SETTINGS,
        enabled: true,
        features: { ...DEFAULT_SETTINGS.features, studioBridgeEnabled: true },
      },
    }),
    false,
  );
  assert.equal(
    shouldShowStudioBridge({
      match: finished,
      settings: {
        ...DEFAULT_SETTINGS,
        enabled: false,
        features: { ...DEFAULT_SETTINGS.features, studioBridgeEnabled: true },
      },
    }),
    false,
  );
});
