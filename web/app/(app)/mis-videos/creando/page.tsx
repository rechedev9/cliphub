import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import { CreatingScreen } from '@/components/creating/creating-screen';

type Props = { searchParams: Promise<{ video?: string | string[]; series?: string | string[] }> };

export const metadata: Metadata = { title: 'Creando' };

export default async function Page({ searchParams }: Props): Promise<ReactNode> {
  const { video, series } = await searchParams;
  return <CreatingScreen videoId={typeof video === 'string' ? video : ''} seriesId={typeof series === 'string' ? series : null} />;
}
