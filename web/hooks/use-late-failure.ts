'use client';

import { useCallback, useEffect, useRef } from 'react';
import { toast } from 'sonner';

export function useLateFailure(show: (text: string) => void): (text: string) => void {
  const mounted = useRef(false);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  return useCallback(
    (text) => {
      if (mounted.current) show(text);
      else toast.error(text);
    },
    [show],
  );
}
