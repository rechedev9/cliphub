'use client';

import { useState, type ReactNode } from 'react';
import { useRouter } from 'next/navigation';
import type { LibraryDemo } from '@/lib/api/library';
import { MATCH_ROW_UNPICKED_CTA, MATCH_ROW_UNPICKED_HINT } from '@/lib/clips/copy';
import { flowHref, type ProduceFormat } from '@/lib/clips/routes';
import { matchDateLabel } from '@/lib/format';
import { libraryRowTeams, type LibraryDemoRow } from '@/lib/produce/library-rows';
import { crearJobFor, toastCrearHandoffError } from '@/components/matches/open-in-crear-button';
import { DemoCardFrame, DemoCover } from '@/components/produce/demo-card';
import { DemoCardHeading, DemoLabels } from '@/components/produce/demo-card-library';
import { Button } from '@/components/ds/button';

type LibraryDemoCardProps = { row: LibraryDemoRow; format: ProduceFormat; onTitleSaved: (saved: LibraryDemo) => void };

export function LibraryDemoCard({ row, format, onTitleSaved }: LibraryDemoCardProps): ReactNode {
  const router = useRouter();
  const { title, score } = libraryRowTeams(row.match);
  const [busy, setBusy] = useState(false);

  const open = () => {
    setBusy(true);
    crearJobFor({ demo: row.demo, format })
      .then((job) => router.push(flowHref(format, { job })))
      .catch((err: unknown) => {
        toastCrearHandoffError(err, row.demo);
        setBusy(false);
      });
  };

  return (
    <DemoCardFrame fileName={row.demo.file_name}>
      <DemoCover
        map={row.match.map}
        dateLabel={matchDateLabel({ playedAt: row.demo.imported_at, source: 'upload' })}
        score={score}
      />
      <div className="flex flex-1 flex-col gap-2 px-3.5 pt-3 pb-3.5">
        <DemoCardHeading demo={row.demo} teams={title} onSaved={onTitleSaved} />
        <DemoLabels demo={row.demo} />
        <span className="text-xs text-(--sp-ink-2)">{MATCH_ROW_UNPICKED_HINT}</span>
        <div className="mt-auto flex flex-wrap items-center gap-2 pt-1">
          <Button type="button" size="sm" variant="secondary" loading={busy} onClick={open} className="w-full truncate">
            {MATCH_ROW_UNPICKED_CTA}
          </Button>
        </div>
      </div>
    </DemoCardFrame>
  );
}
