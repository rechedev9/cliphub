import {
  getLibraryTeam,
  getTeamLineups,
  getTeamProfile,
  listLibraryMatches,
  type LibraryMatch,
  type LibraryTeam,
} from '@/lib/api/library';
import type { TeamLineups, TeamProfile } from '@/lib/api/team-insights';
import { newTeamRequests, type TeamRequests } from './team-requests';

export type TeamRecordData = {
  team: LibraryTeam;
  matches: LibraryMatch[];
  lineups: TeamLineups | null;
  profile: TeamProfile | null;
  requests: TeamRequests;
};

export type TeamRecordReads = {
  team: (teamId: string) => Promise<LibraryTeam>;
  matches: (teamId: string) => Promise<LibraryMatch[]>;
  lineups: (teamId: string) => Promise<TeamLineups>;
  profile: (teamId: string) => Promise<TeamProfile>;
};

const READS: TeamRecordReads = {
  team: getLibraryTeam,
  matches: (teamId) => listLibraryMatches({ team_id: teamId }),
  lineups: getTeamLineups,
  profile: getTeamProfile,
};

export async function loadTeamRecord(teamId: string, reads: TeamRecordReads = READS): Promise<TeamRecordData> {
  const requests = newTeamRequests();
  const [team, matches, lineups, profile] = await Promise.all([
    reads.team(teamId),
    reads.matches(teamId),
    reads.lineups(teamId).catch(() => null),
    reads.profile(teamId).catch(() => null),
  ]);
  return { team, matches, lineups, profile, requests };
}
