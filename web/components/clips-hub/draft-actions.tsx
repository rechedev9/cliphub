'use client';

import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { DropdownMenu } from 'radix-ui';
import { Ellipsis } from 'lucide-react';
import { studioQueryKeys } from '@/lib/studio-query/query-keys';
import type { DraftCard } from '@/lib/studio-query/draft-cards';
import { changeDraft } from '@/lib/studio-query/drafts';
import { Button } from '@/components/ds/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogTitle } from '@/components/ds/dialog';

const labels = { rename: 'Cambiar nombre', copy: 'Duplicar', discard: 'Descartar' };
type Action = keyof typeof labels;

export function DraftActions({ item }: { item: DraftCard }) {
  const client = useQueryClient();
  const [action, setAction] = useState<Action | null>(null);
  const [name, setName] = useState('');
  const [error, setError] = useState(false);
  const discard = action === 'discard';
  const session = item.kind === 'short' || item.kind === 'summary';

  const hint = session ? 'Este borrador se conserva durante esta sesión.' : 'Este borrador se guarda en este equipo.';

  function apply() {
    if (!action || (!discard && !name.trim())) return;
    try {
      changeDraft(session ? sessionStorage : localStorage, { key: item.storageKey, action, name });
      void client.invalidateQueries({ queryKey: studioQueryKeys.drafts.all });
      setAction(null);
    } catch {
      setError(true);
    }
  }

  return (
    <>
      <DropdownMenu.Root>
        <DropdownMenu.Trigger asChild>
          <Button size="sm" variant="ghost" aria-label={'Opciones de ' + item.title}><Ellipsis className="size-4" /></Button>
        </DropdownMenu.Trigger>
        <DropdownMenu.Portal>
          <DropdownMenu.Content align="end" sideOffset={4} className="z-50 rounded-xl border border-(--sp-hairline) bg-(--sp-surface-elevated) p-1 text-[13px] text-(--sp-ink-1) shadow-xl">
            {(['rename', 'copy', 'discard'] as const).map((key) => key === 'copy' && item.kind === 'stream' ? null : (
              <DropdownMenu.Item key={key} className="cursor-pointer rounded-lg px-3 py-2 outline-none data-highlighted:bg-white/10" onSelect={() => {
                setName(((key === 'copy' ? 'Copia de ' : '') + item.title).slice(0, 80));
                setError(false);
                setAction(key);
              }}>{labels[key]}</DropdownMenu.Item>
            ))}
          </DropdownMenu.Content>
        </DropdownMenu.Portal>
      </DropdownMenu.Root>
      <Dialog open={action !== null} onOpenChange={(open) => { if (!open) setAction(null); }}>
        <DialogContent>
          <DialogTitle>{action ? labels[action] : ''}</DialogTitle>
          <DialogDescription>{discard ? 'Se eliminará el borrador «' + item.title + '». Se conservan el original y los vídeos exportados.' : hint}</DialogDescription>
          <form className="grid gap-4" onSubmit={(event) => { event.preventDefault(); apply(); }}>
            {!discard && <input autoFocus aria-label="Nombre del borrador" className="rounded-lg border border-(--sp-hairline-strong) px-3 py-2" required maxLength={80} value={name} onChange={(event) => setName(event.target.value)} />}
            {error && <p role="alert">No se pudo actualizar. Comprueba el espacio disponible y vuelve a intentarlo.</p>}
            <DialogFooter>
              <Button type="button" variant="secondary" onClick={() => setAction(null)}>Cancelar</Button>
              <Button type="submit" disabled={!discard && !name.trim()}>{action ? labels[action] : ''}</Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </>
  );
}
