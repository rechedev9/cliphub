'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import { LIST_UNREAD, hasRows, listReadFailed, listReadRetried, type ListRead } from '@/lib/list-read';

const STALE_TOAST_ID = 'list-read-stale';

export type ListReadState<T> = ListRead<T> & { readonly reload: () => void };

export function useListRead<T>(read: () => Promise<T[]>): ListReadState<T> {
  const [state, setState] = useState<ListRead<T>>(LIST_UNREAD);
  const [attempt, setAttempt] = useState(0);
  const shown = useRef(false);
  useEffect(() => {
    let active = true;
    read()
      .then((items) => {
        if (!active) return;
        shown.current = hasRows(items);
        setState({ items, failure: null });
      })
      .catch((error: unknown) => {
        if (!active) return;
        if (shown.current) toast.error('No se pudo actualizar la lista. Lo que ves puede estar desactualizado.', { id: STALE_TOAST_ID });
        setState((current) => listReadFailed(current, error));
      });
    return () => {
      active = false;
    };
  }, [read, attempt]);
  const reload = useCallback(() => {
    setState(listReadRetried);
    setAttempt((n) => n + 1);
  }, []);
  return { ...state, reload };
}
