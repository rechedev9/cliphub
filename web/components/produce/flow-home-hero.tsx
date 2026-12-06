import type { ReactNode } from 'react';
import type { ProduceFormat } from '@/lib/clips/routes';
import { FLOW_HOME_DESCRIPTION, FLOW_HOME_TITLE } from '@/lib/produce/copy';
import { Surface } from '@/components/ds/surface';

export function FlowHomeHero({ format }: { format: ProduceFormat }): ReactNode {
  return (
    <Surface
      level="z2"
      radius="card"
      aria-labelledby="flow-home-title"
      className="flex flex-col gap-2 px-5 py-4"
    >
      <h1 id="flow-home-title" className="text-balance text-[20px] font-semibold tracking-[-0.02em] text-(--sp-ink-1)">
        {FLOW_HOME_TITLE[format]}
      </h1>
      <p className="max-w-xl text-[13px] text-(--sp-ink-2)">{FLOW_HOME_DESCRIPTION[format]}</p>
    </Surface>
  );
}
