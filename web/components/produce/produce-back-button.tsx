'use client';

import type { ReactNode } from 'react';
import Link from 'next/link';
import { ChevronLeft } from 'lucide-react';
import { Button } from '@/components/ds/button';
import type { ProduceBack } from '@/components/produce/use-produce-back';

export function ProduceBackButton({ back }: { back: ProduceBack }): ReactNode {
  if ('href' in back) {
    return (
      <Button variant="secondary" size="sm" asChild>
        <Link href={back.href}>
          <ChevronLeft aria-hidden />
          {back.label}
        </Link>
      </Button>
    );
  }
  return (
    <Button
      type="button"
      variant="secondary"
      size="sm"
      loading={back.busy === true}
      onClick={back.onSelect}
      title={back.hint}
    >
      <ChevronLeft aria-hidden />
      {back.label}
    </Button>
  );
}
