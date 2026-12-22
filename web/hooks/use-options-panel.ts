'use client';

import { useCallback, useState } from 'react';

export type OptionsPanelState<Id extends string> = {
  open: boolean;
  row: Id | null;
  show: (row?: Id) => void;
  setOpen: (open: boolean) => void;
  setRow: (row: Id | null) => void;
};

export function useOptionsPanel<Id extends string>(initialRow: Id | null = null): OptionsPanelState<Id> {
  const [open, setOpen] = useState(initialRow !== null);
  const [row, setRow] = useState(initialRow);
  const show = useCallback((next?: Id) => {
    setRow(next ?? null);
    setOpen(true);
  }, []);
  return { open, row, show, setOpen, setRow };
}
