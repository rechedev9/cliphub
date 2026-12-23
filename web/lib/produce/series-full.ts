import {
  approveFullDemo,
  FULL_DEMO_CAPTURE_VARIANT,
  fullDemoApprovalKey,
  fullDemoPlanEdit,
  loadFullDemoPlan,
  saveFullDemoPlan,
} from '@/lib/full-demo-plan';
import { fullDemoDraftKey, initialFullDemoOptions } from '@/lib/produce/full-demo-initial';
import { FULL_DEMO_MISSING_FILES, hasMissingFullDemoFiles } from '@/lib/produce/full-demo-requirements';
import type { CreateVideoRequest } from '@/lib/produce/series-short';

export async function seriesFullDemoRounds(jobId: string): Promise<number | null> {
  const loaded = await loadFullDemoPlan(jobId);
  const start = await initialFullDemoOptions({ loaded, editing: false, focus: null, draftKey: fullDemoDraftKey(jobId) });
  return start?.drafted.rounds?.length ?? null;
}

export async function planSeriesFullDemo(jobId: string): Promise<{ request: CreateVideoRequest | null; problem: string | null }> {
  const loaded = await loadFullDemoPlan(jobId);
  const start = await initialFullDemoOptions({ loaded, editing: false, focus: null, draftKey: fullDemoDraftKey(jobId) });
  if (!start) return { request: null, problem: null };
  if (hasMissingFullDemoFiles(start.drafted)) return { request: null, problem: FULL_DEMO_MISSING_FILES };
  const { document } = loaded;
  const planned =
    document && fullDemoApprovalKey(document, start.drafted) ? document : await saveFullDemoPlan(jobId, start.drafted);
  return {
    problem: null,
    request: {
      matchId: jobId,
      playIds: planned.rounds.map((round) => round.round_id),
      mode: 'clean',
      variant: FULL_DEMO_CAPTURE_VARIANT,
      editConfig: fullDemoPlanEdit(approveFullDemo(planned)),
    },
  };
}
