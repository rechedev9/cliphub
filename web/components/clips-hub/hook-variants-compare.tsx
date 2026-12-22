'use client';

import { useState, type ReactNode } from 'react';
import { Download, Eye, GitCompareArrows, Play, TrendingUp } from 'lucide-react';
import { HOOK_MODE_LABEL, type HookVariantOutput } from '@/lib/api/types';
import { warningsOfVideo } from '@/lib/audio-defects';
import { downloadMP4 } from '@/components/clips-hub/output-item';
import { Badge } from '@/components/ds/badge';
import { Button } from '@/components/ds/button';
import { Surface } from '@/components/ds/surface';
import { AudioDefectList } from '@/components/videos/audio-defect-list';

export type HookVariantsCompareProps = {
  variants: readonly HookVariantOutput[];
  title: string;
  warnings?: readonly string[];
  compact?: boolean;
};

function formatRetention(value: number | undefined): string {
  if (value === undefined || !Number.isFinite(value)) return 'Sin datos aún';
  return `${Math.round(value)} %`;
}

function formatViews(value: number | undefined): string {
  if (value === undefined || !Number.isFinite(value)) return 'Sin datos aún';
  return new Intl.NumberFormat('es-ES').format(Math.round(value));
}

export function HookVariantsCompare({
  variants,
  title,
  warnings = [],
  compact = false,
}: HookVariantsCompareProps): ReactNode {
  const [playingNames, setPlayingNames] = useState<readonly string[]>(() =>
    compact ? variants.map((entry) => entry.name) : [],
  );

  if (variants.length < 2) return null;

  const togglePlay = (name: string): void => {
    setPlayingNames((current) =>
      current.includes(name) ? current.filter((item) => item !== name) : [...current, name],
    );
  };

  return (
    <Surface level="z2" className="flex flex-col gap-3 p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <GitCompareArrows aria-hidden className="size-4 text-(--sp-brand)" />
          <h2 className="text-[14px] font-semibold text-(--sp-ink-1)">
            Variantes de gancho ({variants.length})
          </h2>
        </div>
        <span className="text-xs text-(--sp-ink-3)">
          Misma captura y mismas jugadas · comparativa lado a lado
        </span>
      </div>

      <div className={variants.length === 2 ? 'grid gap-3 md:grid-cols-2' : 'grid gap-3 md:grid-cols-3'}>
        {variants.map((variant) => {
          const label = HOOK_MODE_LABEL[variant.mode];
          const playing = playingNames.includes(variant.name);
          const hasStats = variant.stats !== undefined && (variant.stats.avgViewPercentage !== undefined || variant.stats.viewCount !== undefined);
          return (
            <Surface
              key={variant.name}
              level="z1"
              radius="control"
              className="flex min-w-0 flex-col justify-between gap-3 p-3"
            >
              <div className="flex flex-col gap-2">
                <div className="flex flex-wrap items-center justify-between gap-1.5">
                  <span className="text-[13px] font-semibold text-(--sp-ink-1)">{label}</span>
                  <Badge tone={variant.mode === 'best_kill' ? 'brand' : 'neutral'}>{variant.name}</Badge>
                </div>

                {playing ? (
                  <video
                    controls
                    preload="metadata"
                    src={variant.url}
                    className="max-h-72 w-full rounded-[var(--sp-radius-control)] bg-(--sp-canvas)"
                    aria-label={`${title} · ${label}`}
                  />
                ) : null}

                <AudioDefectList warnings={warningsOfVideo(warnings, variant.name)} />

                <div className="flex flex-wrap items-center gap-3 rounded-[var(--sp-radius-control)] border border-(--sp-hairline) px-2.5 py-1.5 text-xs text-(--sp-ink-2)">
                  <span className="inline-flex items-center gap-1 tabular-nums">
                    <TrendingUp aria-hidden className="size-3.5 text-(--sp-ink-3)" />
                    Retención: <strong className="font-medium text-(--sp-ink-1)">{formatRetention(variant.stats?.avgViewPercentage)}</strong>
                  </span>
                  <span className="inline-flex items-center gap-1 tabular-nums">
                    <Eye aria-hidden className="size-3.5 text-(--sp-ink-3)" />
                    Vistas: <strong className="font-medium text-(--sp-ink-1)">{hasStats ? formatViews(variant.stats?.viewCount) : 'Sin datos aún'}</strong>
                  </span>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                <Button
                  type="button"
                  size="sm"
                  variant={playing ? 'primary' : 'secondary'}
                  aria-pressed={playing}
                  onClick={() => togglePlay(variant.name)}
                >
                  <Play aria-hidden />
                  {playing ? 'Ocultar' : 'Reproducir'}
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="secondary"
                  onClick={() => downloadMP4(variant.url, `${title} (${label})`)}
                >
                  <Download aria-hidden />
                  MP4
                </Button>
              </div>
            </Surface>
          );
        })}
      </div>
    </Surface>
  );
}
