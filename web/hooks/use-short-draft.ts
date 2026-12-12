'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { draftVersion } from '@/lib/studio-query/drafts';
import { preRollOf, preRolledSelection } from '@/lib/produce/pre-roll';
import { estimatedSelectionSeconds } from '@/lib/produce/short-selection';
import type { Play } from '@/lib/api/types';
import { clearShortDraft, defaultShortSettings, loadShortDraft, saveShortDraft, summaryDraftId, type ShortSettings } from '@/lib/produce/short-draft';

type ShortDraftOptions = {
  matchId: string;
  plays: Play[];
  /** Death clips a saved death-reel draft may have selected. */
  deathPlays?: Play[];
  /** From the analysis area: those plays open selected, even over a saved draft. */
  focusIds?: readonly string[];
  /** The length the first auto pick fills. */
  targetSeconds?: number;
  /** Editar in Mis vídeos: the version's settings, over any saved draft. */
  seed?: ShortSettings | null;
  /** A one-player 16:9 summary: every play selected, in a draft of its own. */
  summary?: boolean;
};

/** The producer is keyed by matchId. Polls must not reinitialize the user's choices. */
export function useShortDraft({ matchId: jobId, plays, deathPlays = [], focusIds = [], targetSeconds, seed = null, summary = false }: ShortDraftOptions) {
  const version = draftVersion(jobId, useSearchParams().get('copia'));
  const matchId = summary ? summaryDraftId(version) : version;
  const [previous, setPrevious] = useState<Pick<ShortSettings, 'selectedIds' | 'manualOrder'> | null>(null);
  const [saved, setSaved] = useState<boolean | null>(null);
  const [initial] = useState(() => {
    const validIds = new Set([...plays, ...deathPlays].map((play) => play.id));
    if (seed) return { settings: seed, validIds, focus: null, seeded: true };
    const base = defaultShortSettings(plays, { deathPlays, targetSeconds, summary });
    const focus = focusIds.length > 0 ? [...focusIds] : null;
    return { settings: focus ? { ...base, selectedIds: focus } : base, validIds, focus, seeded: false };
  });
  const [settings, setSettings] = useState(initial.settings);
  const [sources] = useState(() => ({ plays, deathPlays }));
  const current = useRef(initial.settings);
  const initialized = useRef(false);
  const edited = useRef(false);
  const [loaded, setLoaded] = useState(false);
  const [restored, setRestored] = useState(false);
  const [userEdited, setUserEdited] = useState(false);

  useEffect(() => {
    const loaded = initial.seeded ? null : loadShortDraft(matchId, initial.validIds);
    const saved = loaded && initial.focus ? { ...loaded, selectedIds: initial.focus } : loaded;
    current.current = saved ?? initial.settings;
    edited.current = saved !== null;
    initialized.current = true;
    setSettings(current.current);
    setRestored(saved !== null);
    setLoaded(true);
  }, [matchId, initial]);

  const updateSettings = useCallback((change: Partial<ShortSettings> | ((value: ShortSettings) => Partial<ShortSettings>), userEdit = true) => {
    if (!initialized.current) return;
    const patch = typeof change === 'function' ? change(current.current) : change;
    const next = { ...current.current, ...patch };
    if (patch.selectedIds && userEdit) {
      setPrevious(next.editConfig.deathReel === current.current.editConfig.deathReel ? { selectedIds: current.current.selectedIds, manualOrder: current.current.manualOrder } : null);
    }
    current.current = next;
    if (userEdit) {
      edited.current = true;
      setUserEdited(true);
    }
    // Save in the event, not in a delayed effect that navigation could cancel.
    if (edited.current) {
      const selection = preRolledSelection(next.editConfig.deathReel || !sources.plays.length ? sources.deathPlays : sources.plays,
        { selectedIds: new Set(next.selectedIds), preRollSeconds: preRollOf(next.editConfig) });
      setSaved(saveShortDraft(matchId, { ...next, estimatedSeconds: estimatedSelectionSeconds(selection, {
        victimReplay: next.editConfig.victimReplay === true, victimReplaySpeed: next.editConfig.victimReplaySpeed,
      }) }));
    }
    setSettings(next);
  }, [matchId, sources]);

  const discardDraft = useCallback(() => {
    setPrevious(null);
    setSaved(null);
    edited.current = false;
    setUserEdited(false);
    clearShortDraft(matchId);
    setRestored(false);
  }, [matchId]);

  const resetSettings = useCallback((next: ShortSettings) => {
    discardDraft();
    current.current = next;
    setSettings(next);
  }, [discardDraft]);

  const undo = previous ? () => {
    updateSettings(previous);
    setPrevious(null);
  } : undefined;
  return { saved, undo, settings, updateSettings, resetSettings, discardDraft, loaded, restored, userEdited };
}
