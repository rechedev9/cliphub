import type { ReactNode } from 'react';
import { PRODUCE_FORMAT } from '@/lib/clips/routes';
import { SeriesBoard } from '@/components/series/series-board';

export default async function Page({ params }: { params: Promise<{ id: string }> }): Promise<ReactNode> {
  const { id } = await params;
  return <SeriesBoard id={id} format={PRODUCE_FORMAT.short} />;
}
