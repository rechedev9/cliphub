import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import { notFound } from 'next/navigation';
import { FaceitMatchRoom } from '@/components/matches/faceit-match-room';
import { isFaceitPlayerID } from '@/lib/api/faceit';

export const metadata: Metadata = { title: 'Sala FACEIT' };

export default async function FaceitMatchRoomPage({
  params,
}: {
  params: Promise<{ roomId: string }>;
}): Promise<ReactNode> {
  const { roomId } = await params;
  if (!isFaceitPlayerID(roomId)) {
    notFound();
  }
  return <FaceitMatchRoom roomId={roomId} />;
}
