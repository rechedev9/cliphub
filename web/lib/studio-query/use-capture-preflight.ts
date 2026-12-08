import { useQuery } from '@tanstack/react-query';
import { fetchCapturePreflight, type CapturePreflightReport } from '../api/capture-preflight.ts';
import { currentEdition } from '../edition-routes.ts';
import { studioQueryKeys } from './query-keys.ts';

export function useCapturePreflight(options?: {
  readonly jobId?: string;
  readonly enabled?: boolean;
}) {
  const jobId = options?.jobId;
  const isDesktop = currentEdition() === 'desktop';
  return useQuery<CapturePreflightReport>({
    queryKey: studioQueryKeys.status.capturePreflight(jobId),
    queryFn: ({ signal }) => fetchCapturePreflight({ jobId, signal }),
    enabled: isDesktop && (options?.enabled ?? true),
    staleTime: 15_000,
    refetchInterval: (query) => (query.state.data?.encoder.probing ? 1500 : false),
  });
}
