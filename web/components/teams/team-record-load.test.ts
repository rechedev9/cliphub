import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import ts from 'studio-typescript-parser';
import type { LibraryMatch, LibraryTeam } from '../../lib/api/library.ts';
import type { TeamLineups, TeamProfile } from '../../lib/api/team-insights.ts';
import type { TeamRecordReads } from './team-record-load.ts';

const WEB_ROOT = new URL('../../', import.meta.url).href;
const SOURCE_SUFFIXES = ['.ts', '.tsx', '/index.ts'];

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (context.parentURL?.includes('/node_modules/')) return nextResolve(specifier, context);
    if (specifier.startsWith('next/') && !specifier.endsWith('.js')) return nextResolve(`${specifier}.js`, context);
    const isAlias = specifier.startsWith('@/');
    if (!isAlias && !specifier.startsWith('.')) return nextResolve(specifier, context);
    const target = isAlias ? new URL(specifier.slice(2), WEB_ROOT).href : specifier;
    for (const suffix of ['', ...SOURCE_SUFFIXES]) {
      try {
        return nextResolve(target + suffix, context);
      } catch {
        continue;
      }
    }
    return nextResolve(target, context);
  },
  load(url, context, nextLoad) {
    if (!url.endsWith('.tsx')) return nextLoad(url, context);
    const { outputText } = ts.transpileModule(readFileSync(fileURLToPath(url), 'utf8'), {
      compilerOptions: { jsx: ts.JsxEmit.ReactJSX, module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
    });
    return { format: 'module', source: outputText, shortCircuit: true };
  },
});

const { loadTeamRecord } = await import('./team-record-load.ts');

const TEAM: LibraryTeam = {
  id: 'team-1',
  name: 'Equipo',
  aliases: [],
  match_count: 1,
  roster: [{ steamid64: '76561198000000001', nick: 'a', first_played_at: '2026-01-01T00:00:00Z', last_played_at: '2026-01-02T00:00:00Z', matches: 1 }],
  created_at: '2026-01-01T00:00:00Z',
  updated_at: '2026-01-02T00:00:00Z',
};

const MATCH: LibraryMatch = {
  id: 'match-1',
  demo_id: 'demo-1',
  map: 'de_mirage',
  played_at: '2026-01-02T00:00:00Z',
  source: 'unknown',
  tickrate: 64,
  duration_ticks: 1000,
  round_count: 24,
  teams: [],
  created_at: '2026-01-02T00:00:00Z',
  updated_at: '2026-01-02T00:00:00Z',
};

const LINEUPS: TeamLineups = { team_id: TEAM.id, team_name: TEAM.name, latest_match: null, latest: [], others: [] };
const PROFILE: TeamProfile = { team_id: TEAM.id, own: false, hltv_rank: 0, own_teams: 0 };

function reads(overrides: Partial<TeamRecordReads> = {}) {
  const calls: string[] = [];
  const value: TeamRecordReads = {
    team: async (teamId: string) => {
      calls.push(`team:${teamId}`);
      return TEAM;
    },
    matches: async (teamId: string) => {
      calls.push(`matches:${teamId}`);
      return [MATCH];
    },
    lineups: async (teamId: string) => {
      calls.push(`lineups:${teamId}`);
      return LINEUPS;
    },
    profile: async (teamId: string) => {
      calls.push(`profile:${teamId}`);
      return PROFILE;
    },
    ...overrides,
  };
  return { calls, value };
}

test('opening a team record reads the team, matches, lineups and profile and leaves Plantilla requests untouched', async () => {
  const { calls, value } = reads();
  const data = await loadTeamRecord(TEAM.id, value);
  assert.deepEqual(calls.sort(), [`lineups:${TEAM.id}`, `matches:${TEAM.id}`, `profile:${TEAM.id}`, `team:${TEAM.id}`]);
  assert.equal(data.team, TEAM);
  assert.deepEqual(data.matches, [MATCH]);
  assert.equal(data.lineups, LINEUPS);
  assert.equal(data.profile, PROFILE);
  assert.equal(data.requests.roles.size, 0);
  assert.equal(data.requests.matches.size, 0);
});

test('a lineups or profile failure keeps the team and matches and yields null for the missing side', async () => {
  const { value } = reads({
    lineups: async () => {
      throw new Error('lineups down');
    },
    profile: async () => {
      throw new Error('profile down');
    },
  });
  const data = await loadTeamRecord(TEAM.id, value);
  assert.equal(data.team, TEAM);
  assert.deepEqual(data.matches, [MATCH]);
  assert.equal(data.lineups, null);
  assert.equal(data.profile, null);
});

test('a team read failure rejects so the page can show not found or the load error', async () => {
  const { value } = reads({
    team: async () => {
      throw new Error('missing team');
    },
  });
  await assert.rejects(loadTeamRecord(TEAM.id, value), /missing team/);
});
