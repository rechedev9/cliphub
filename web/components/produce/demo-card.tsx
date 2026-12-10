'use client';

import { useState, type ReactNode } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Trash2 } from 'lucide-react';
import { jobFailureTitle, parseFailureReason } from '@/lib/api/failure-reason';
import type { LibraryDemo } from '@/lib/api/library';
import { engineMapName, mapShotUrl } from '@/lib/api/game-assets';
import { MATCH_ROW_UNPICKED_CTA, MATCH_ROW_UNPICKED_HINT } from '@/lib/clips/copy';
import {
  fullChipLabel,
  HUB_ROW_STAGE,
  matchMetaParts,
  OUTPUT_TONE,
  shortsChipTone,
  type HubMatch,
  type OutputTone,
} from '@/lib/clips/hub';
import { flowHref, PRODUCE_FORMAT, produceHref, type ProduceFormat } from '@/lib/clips/routes';
import { deleteErrorMessage, deleteFeedbackTone } from '@/lib/delete-error';
import { matchDateLabel, prettyMapName } from '@/lib/format';
import { FLOW_PRODUCE_CTA } from '@/lib/produce/copy';
import { demoDeleteLabel, demoDeletePrompt, type DemoRowGroup } from '@/lib/produce/demo-rows';
import { libraryRowTeams, type LibraryDemoRow } from '@/lib/produce/library-rows';
import { cn } from '@/lib/utils';
import { MapCover } from '@/components/brand/map-cover';
import { crearJobFor, toastCrearHandoffError } from '@/components/matches/open-in-crear-button';
import { parseScore } from '@/components/matches/match-score';
import { DemoCardHeading, DemoLabels } from '@/components/produce/demo-card-library';
import { SafeCoverImage } from '@/components/produce/design-selector';
import { Badge, type BadgeProps } from '@/components/ds/badge';
import { Button } from '@/components/ds/button';
import { ConfirmDialog } from '@/components/ds/confirm-dialog';
import { ProgressBar } from '@/components/ds/progress-bar';
import { Surface } from '@/components/ds/surface';

const OUTPUT_BADGE_TONE: Record<OutputTone, NonNullable<BadgeProps['tone']>> = {
  neutral: 'neutral',
  stream: 'brand',
  danger: 'danger',
  success: 'success',
  primary: 'brand',
};

export function madeCount(row: HubMatch, format: ProduceFormat): number {
  return format === PRODUCE_FORMAT.short ? row.shorts.length : row.fulls.length;
}

type DemoCardProps = {
  row: DemoRowGroup;
  format: ProduceFormat;
  library?: LibraryDemoRow | undefined;
  hasDraft?: boolean;
  onChange: () => void;
  onTitleSaved: (saved: LibraryDemo) => void;
  onDelete: () => Promise<void>;
};

export function DemoCard({ row, format, library, hasDraft = false, onChange, onTitleSaved, onDelete }: DemoCardProps): ReactNode {
  const router = useRouter();
  const { match, stage } = row;
  const mapName = prettyMapName(match.map);
  const parsing = stage === HUB_ROW_STAGE.parsing;
  const ready = stage === HUB_ROW_STAGE.ready;
  const made = madeCount(row, format);
  const meta = matchMetaParts(match, '').filter((part) => part !== '');
  const teams = library === undefined ? null : libraryRowTeams(library.match);
  const score = match.score === '' ? (teams?.score ?? '') : match.score;
  const [switchingPlayer, setSwitchingPlayer] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  const switchPlayer = () => {
    if (library === undefined) return;
    setSwitchingPlayer(true);
    crearJobFor({ demo: library.demo, format, pickPlayers: true })
      .then((job) => router.push(flowHref(format, { job })))
      .catch((err: unknown) => {
        toastCrearHandoffError(err, library.demo);
        setSwitchingPlayer(false);
      });
  };

  const confirmDelete = async () => {
    setDeleteError(null);
    try {
      await onDelete();
      onChange();
    } catch (err) {
      setDeleteError(deleteErrorMessage(err));
    }
  };

  const deleteLabel = demoDeleteLabel(row, mapName);

  return (
    <DemoCardFrame fileName={library?.demo.file_name}>
      <DemoCover
        map={match.map}
        thumbnailUrl={match.thumbnailUrl}
        striped={parsing}
        badge={<DemoStatusBadge row={row} />}
        dateLabel={matchDateLabel(match)}
        score={score}
      />

      <div className="flex flex-1 flex-col gap-2 px-3.5 pt-3 pb-3.5">
        <DemoCardHeading demo={library?.demo} teams={teams?.title ?? ''} onSaved={onTitleSaved} />
        {meta.length > 0 ? <p className="text-xs wrap-anywhere text-(--sp-ink-2)">{meta.join(' · ')}</p> : null}
        {library === undefined ? null : <DemoLabels demo={library.demo} />}
        <div className="flex flex-wrap items-center gap-1.5">
          <StateLine row={row} format={format} />
          {hasDraft ? (
            <Badge tone="brand" size="sm" dot>
              Borrador guardado
            </Badge>
          ) : null}
        </div>
        {ready && library !== undefined ? (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            loading={switchingPlayer}
            onClick={switchPlayer}
            className="-ml-2 h-7 self-start px-2 text-xs text-(--sp-ink-2)"
          >
            Cambiar jugador
          </Button>
        ) : null}
        <div className="mt-auto flex flex-wrap items-center gap-2 pt-1">
          {ready ? (
            <Button asChild variant="primary" size="sm" className="min-w-0 flex-1 shrink">
              <Link href={produceHref(match.id, format)} className="truncate">
                {made === 0 ? FLOW_PRODUCE_CTA[format].first : FLOW_PRODUCE_CTA[format].again}
              </Link>
            </Button>
          ) : null}
          {stage === HUB_ROW_STAGE.unpicked ? (
            <Button asChild size="sm" variant="secondary" className="min-w-0 flex-1 shrink">
              <Link href={flowHref(format, { job: match.id })} className="truncate">
                {MATCH_ROW_UNPICKED_CTA}
              </Link>
            </Button>
          ) : null}
          {parsing ? <span className="flex-1 text-xs text-(--sp-ink-3)">Podrás crear al terminar</span> : null}
          {stage === HUB_ROW_STAGE.failed ? <span className="flex-1" /> : null}
          <ConfirmDialog
            title={demoDeletePrompt(row) ?? `¿Borrar ${deleteLabel}?`}
            description={`Se borra ${deleteLabel}. No se puede deshacer.`}
            confirmLabel="Borrar"
            pendingLabel="Borrando…"
            onConfirm={confirmDelete}
            trigger={
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                aria-label={`Borrar ${deleteLabel}`}
                title={`Borrar ${deleteLabel}`}
                className="text-(--sp-ink-3) hover:bg-(--sp-danger)/12 hover:text-(--sp-danger)"
              >
                <Trash2 aria-hidden />
              </Button>
            }
          />
          {deleteError ? (
            <p
              role="status"
              className={cn(
                'basis-full text-xs',
                deleteFeedbackTone(deleteError) === 'notice' ? 'text-(--sp-ink-2)' : 'text-(--sp-danger)',
              )}
            >
              {deleteError}
            </p>
          ) : null}
        </div>
      </div>
    </DemoCardFrame>
  );
}

export function DemoCardFrame({ children, fileName }: { children: ReactNode; fileName?: string | undefined }): ReactNode {
  return (
    <Surface
      level="z2"
      radius="card"
      interactive
      title={fileName}
      className="flex flex-col overflow-hidden"
    >
      {children}
    </Surface>
  );
}

type DemoCoverProps = {
  map: string;
  thumbnailUrl?: string | undefined;
  striped?: boolean;
  badge?: ReactNode;
  dateLabel: string;
  score: string;
};

export function DemoCover({ map, thumbnailUrl, striped = false, badge, dateLabel, score }: DemoCoverProps): ReactNode {
  const mapName = prettyMapName(map);
  const engine = engineMapName(map);
  const shotUrl = engine ? mapShotUrl(engine) : undefined;
  return (
    <div className="relative flex h-28 flex-col justify-between overflow-hidden bg-(--sp-canvas) px-3.5 py-3">
      <span aria-hidden className="absolute inset-0">
        <MapCover map={map} />
        <span className="absolute inset-0">
          <SafeCoverImage src={shotUrl} className="brightness-[0.8]" />
        </span>
        <span className="absolute inset-0">
          <SafeCoverImage src={thumbnailUrl} />
        </span>
      </span>
      <span
        aria-hidden
        className="absolute inset-0 bg-gradient-to-t from-black/85 via-black/35 to-black/55"
      />
      {striped ? (
        <span
          aria-hidden
          className="absolute inset-0 bg-[repeating-linear-gradient(-45deg,transparent_0_8px,rgba(255,255,255,0.04)_8px_16px)]"
        />
      ) : null}
      <div className="relative flex items-center justify-between gap-2">
        {badge}
        <span className="ml-auto truncate text-xs text-(--sp-ink-2)">{dateLabel}</span>
      </div>
      <div className="relative flex items-baseline justify-between gap-2">
        <h3 className="min-w-0 truncate text-[18px] font-semibold leading-none tracking-[-0.02em] text-(--sp-ink-1)">
          {mapName}
        </h3>
        <Score score={score} />
      </div>
    </div>
  );
}

function DemoStatusBadge({ row }: { row: DemoRowGroup }): ReactNode {
  if (row.stage === HUB_ROW_STAGE.parsing) {
    return (
      <Badge tone="brand" dot pulse size="sm">
        Analizando
      </Badge>
    );
  }
  if (row.stage === HUB_ROW_STAGE.failed) {
    return (
      <Badge tone="danger" size="sm">
        Error
      </Badge>
    );
  }
  if (row.stage === HUB_ROW_STAGE.unpicked) return <span />;
  const { ours, theirs } = parseScore(row.match.score);
  if (ours === null || theirs === null) return <span />;
  if (ours > theirs) {
    return (
      <Badge tone="success" size="sm">
        Victoria
      </Badge>
    );
  }
  if (ours < theirs) {
    return (
      <Badge tone="danger" size="sm">
        Derrota
      </Badge>
    );
  }
  return (
    <Badge tone="neutral" size="sm">
      Empate
    </Badge>
  );
}

function Score({ score }: { score: string }): ReactNode {
  const { ours, theirs } = parseScore(score);
  if (ours === null || theirs === null) return null;
  return (
    <span
      role="img"
      aria-label={`Marcador ${ours} a ${theirs}`}
      className="shrink-0 font-mono text-[15px] font-semibold tabular-nums text-(--sp-ink-1)"
    >
      {ours} : {theirs}
    </span>
  );
}

function StateLine({ row, format }: { row: DemoRowGroup; format: ProduceFormat }): ReactNode {
  const { match, stage } = row;
  if (stage === HUB_ROW_STAGE.parsing) {
    return (
      <div role="status" className="flex w-full flex-col gap-1.5">
        <span className="text-xs text-(--sp-ink-1)">
          {match.player === undefined ? 'Analizando la demo' : `Analizando las jugadas de ${match.player}`}
        </span>
        <ProgressBar indeterminate tone="brand" size="xs" label="Analizando demo" />
      </div>
    );
  }
  if (stage === HUB_ROW_STAGE.unpicked) {
    return <span className="text-xs text-(--sp-ink-2)">{MATCH_ROW_UNPICKED_HINT}</span>;
  }
  if (stage === HUB_ROW_STAGE.failed) {
    return (
      <span role="status" className="flex flex-col gap-0.5">
        <span className="text-xs font-medium text-(--sp-danger)">{jobFailureTitle(match.failureReason)}</span>
        <span className="text-xs text-(--sp-ink-2)">{parseFailureReason(match.failureReason, { job: true }).message}</span>
      </span>
    );
  }
  return <MadeChip row={row} format={format} />;
}

function MadeChip({ row, format }: { row: HubMatch; format: ProduceFormat }): ReactNode {
  if (format === PRODUCE_FORMAT.full) {
    const [latest] = row.fulls;
    return latest === undefined ? null : (
      <Badge tone={OUTPUT_BADGE_TONE[OUTPUT_TONE[latest.state]]} size="sm">
        {fullChipLabel(row.fulls)}
      </Badge>
    );
  }
  return row.shorts.length > 0 ? (
    <Badge tone={OUTPUT_BADGE_TONE[shortsChipTone(row.shorts)]} size="sm">
      Shorts · {row.shorts.length}
    </Badge>
  ) : null;
}
