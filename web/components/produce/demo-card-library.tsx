'use client';

import { useState, type ReactNode } from 'react';
import { Pencil } from 'lucide-react';
import type { LibraryDemo } from '@/lib/api/library';
import { demoHeading } from '@/lib/library/demo-title';
import { SOURCE_LABEL } from '@/lib/library/partidas';
import { cn } from '@/lib/utils';
import { DemoTitleEditor } from '@/components/matches/demo-title-editor';
import { Badge } from '@/components/ds/badge';
import { Button } from '@/components/ds/button';

const CARD_TAGS = 3;

type DemoCardHeadingProps = {
  demo: LibraryDemo | undefined;
  teams: string;
  onSaved: (saved: LibraryDemo) => void;
};

export function DemoCardHeading({ demo, teams, onSaved }: DemoCardHeadingProps): ReactNode {
  const [editing, setEditing] = useState(false);
  if (editing && demo !== undefined) {
    return <DemoTitleEditor demo={demo} onSaved={onSaved} onClose={() => setEditing(false)} />;
  }
  const { heading, secondary } = demoHeading({ title: demo?.title, teams, fallback: '' });
  if (heading === '' && demo === undefined) return null;
  const titled = demo?.title !== undefined && demo.title !== '';
  const action = titled ? 'Cambiar el título' : 'Poner título';
  return (
    <div className="flex items-start gap-1">
      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
        {heading === '' ? null : (
          <p className={cn('wrap-anywhere', titled ? 'text-[13px] font-semibold text-(--sp-ink-1)' : 'text-xs text-(--sp-ink-2)')}>
            {heading}
          </p>
        )}
        {secondary === '' ? null : <p className="text-xs wrap-anywhere text-(--sp-ink-2)">{secondary}</p>}
      </div>
      {demo === undefined ? null : (
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          title={action}
          aria-label={action}
          className="-mr-1 shrink-0 text-(--sp-ink-3)"
          onClick={() => setEditing(true)}
        >
          <Pencil aria-hidden />
        </Button>
      )}
    </div>
  );
}

export function DemoLabels({ demo }: { demo: LibraryDemo }): ReactNode {
  const shown = demo.tags.slice(0, CARD_TAGS);
  const folded = demo.tags.slice(CARD_TAGS);
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      <Badge tone="neutral" size="sm" className={demo.source === 'unknown' ? 'text-(--sp-ink-3)' : undefined}>
        {SOURCE_LABEL[demo.source]}
      </Badge>
      {shown.map((tag) => (
        <Badge key={tag} tone="neutral" size="sm">
          <span className="max-w-32 truncate" title={tag}>
            {tag}
          </span>
        </Badge>
      ))}
      {folded.length > 0 ? (
        <Badge tone="neutral" size="sm" title={folded.join(', ')}>
          +{folded.length}
          <span className="sr-only">{` etiquetas más: ${folded.join(', ')}`}</span>
        </Badge>
      ) : null}
    </div>
  );
}
