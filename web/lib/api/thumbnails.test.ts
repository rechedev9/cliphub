import assert from 'node:assert/strict';
import test from 'node:test';
import { parseCoverCandidates, selectedCoverThumbnailUrl, thumbnailExportUrl } from './thumbnails.ts';

const JOB = '11111111-1111-4111-8111-111111111111';
const REV = '22222222-2222-4222-8222-222222222222';

test('parses cover candidates and pins preview URLs to revision', () => {
  const parsed = parseCoverCandidates({
    job_id: JOB,
    variant: 'viral-60-clean',
    name: 'seg-001',
    has_cover: true,
    selected_index: 1,
    selected_time_seconds: 4.5,
    cover_updated_at: '2026-12-08T18:00:00Z',
    candidates: [
      { index: 0, tick: 100, time_seconds: 1.2, weapon: 'AK-47', victim: 'ropz', headshot: true },
      { index: 1, tick: 220, time_seconds: 4.5, weapon: 'AWP', victim: 'donk', clutch_vs: 2, clutch_won: true },
    ],
  }, { jobId: JOB, variant: 'viral-60-clean', name: 'seg-001', revision: REV });

  assert.ok(parsed);
  assert.equal(parsed.selectedIndex, 1);
  assert.equal(parsed.candidates.length, 2);
  assert.equal(parsed.candidates[1]?.clutchWon, true);
  assert.equal(
    parsed.candidates[0]?.previewUrl,
    `/api/demos/${JOB}/renders/viral-60-clean/covers/seg-001/candidates/0?revision=${REV}`,
  );
  assert.equal(
    selectedCoverThumbnailUrl({ jobId: JOB, variant: 'viral-60-clean', name: 'seg-001', revision: REV }, parsed.coverUpdatedAt),
    `/api/demos/${JOB}/renders/viral-60-clean/covers/seg-001?revision=${REV}&v=2026-12-08T18%3A00%3A00Z`,
  );

  const downloadBase = `/api/demos/${JOB}/renders/viral-60-clean/covers/seg-001/thumbnail?revision=${REV}`;
  assert.equal(thumbnailExportUrl(downloadBase), downloadBase);
  assert.equal(thumbnailExportUrl(downloadBase, { template: 'none', title: 'Ignored' }), downloadBase);
  assert.equal(
    thumbnailExportUrl(downloadBase, { template: 'editorial', title: '  4K en Mirage  ' }),
    `${downloadBase}&template=editorial&title=4K+en+Mirage`,
  );
  assert.equal(
    thumbnailExportUrl(downloadBase, { template: 'editorial', title: '   ' }),
    `${downloadBase}&template=editorial`,
  );
});
