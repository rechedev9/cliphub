export interface VetoCandidate {
  key: string;
  label: string;
}

export type VetoMode = 'ban' | 'pick';

function normalizeToken(value: string): string {
  const lower = value.trim().toLowerCase().replace(/^de_/, '');
  return lower.replace(/\s+/g, '');
}

export function chooseVetoTarget(
  candidates: VetoCandidate[],
  priorityBestToWorst: string[],
  mode: VetoMode,
): VetoCandidate | null {
  if (candidates.length === 0) {
    return null;
  }
  const rankMap = new Map<string, number>();
  priorityBestToWorst.forEach((entry, index) => {
    rankMap.set(normalizeToken(entry), index);
  });

  const scored = candidates.map((candidate, originalIndex) => {
    const byKey = rankMap.get(normalizeToken(candidate.key));
    const byLabel = rankMap.get(normalizeToken(candidate.label));
    const rank = byKey ?? byLabel ?? priorityBestToWorst.length + originalIndex;
    return { candidate, rank, originalIndex };
  });

  scored.sort((a, b) => {
    if (mode === 'pick') {
      return a.rank - b.rank || a.originalIndex - b.originalIndex;
    }
    return b.rank - a.rank || a.originalIndex - b.originalIndex;
  });

  return scored[0]?.candidate ?? null;
}

export function isCaptainForMatch(
  currentUserId: string | null,
  faction1Leader: string,
  faction2Leader: string,
): boolean {
  if (!currentUserId) {
    return false;
  }
  return currentUserId === faction1Leader || currentUserId === faction2Leader;
}
