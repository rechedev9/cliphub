'use client';

import { useId, useState, type ReactElement } from 'react';
import { useMutation } from '@tanstack/react-query';
import { MessageSquarePlus } from 'lucide-react';
import {
  getFeedbackDiagnostics,
  MAX_FEEDBACK_CONTACT,
  MAX_FEEDBACK_MESSAGE,
  sendFeedback,
  type FeedbackDiagnostics,
  type FeedbackKind,
} from '@/lib/api/feedback';
import { cn } from '@/lib/utils';
import { Button, DS_FOCUS_RING } from '@/components/ds/button';
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ds/dialog';
import { Input } from '@/components/ds/input';
import { SegmentedControl, type SegmentedOption } from '@/components/ds/segmented-control';
import { Switch } from '@/components/ds/switch';

const KINDS: readonly SegmentedOption<FeedbackKind>[] = [
  { value: 'bug', label: 'Un fallo' },
  { value: 'idea', label: 'Una idea' },
  { value: 'other', label: 'Otra cosa' },
];

const QUESTIONS: Readonly<Record<FeedbackKind, string>> = {
  bug: '¿Qué ha pasado y qué esperabas?',
  idea: '¿Qué te gustaría poder hacer?',
  other: '¿Qué quieres contarnos?',
};

export function DesktopFeedback({ collapsed }: { readonly collapsed: boolean }): ReactElement {
  const id = useId();
  const [open, setOpen] = useState(false);
  const [kind, setKind] = useState<FeedbackKind>('bug');
  const [message, setMessage] = useState('');
  const [contact, setContact] = useState('');
  const [attach, setAttach] = useState(false);
  const diagnostics = useMutation({ mutationFn: getFeedbackDiagnostics, networkMode: 'always' });
  const send = useMutation({
    mutationFn: sendFeedback,
    networkMode: 'always',
    onSuccess: () => {
      setMessage('');
      setAttach(false);
      diagnostics.reset();
    },
  });
  const sent = send.data;
  const attached = attach ? diagnostics.data ?? null : null;
  const ready = message.trim() !== '' && (!attach || attached !== null);

  const changeAttach = (next: boolean): void => {
    setAttach(next);
    if (next) diagnostics.mutate();
    else diagnostics.reset();
  };

  const changeOpen = (next: boolean): void => {
    if (send.isPending) return;
    setOpen(next);
    if (!next) return;
    send.reset();
    if (attach) diagnostics.mutate();
  };

  return (
    <Dialog open={open} onOpenChange={changeOpen}>
      <DialogTrigger asChild>
        <button
          type="button"
          title={collapsed ? 'Enviar comentarios' : undefined}
          aria-label={collapsed ? 'Enviar comentarios' : undefined}
          className={cn(
            'flex h-9 items-center gap-2.5 rounded-[var(--sp-radius-control)] text-left text-[13px] font-medium text-(--sp-ink-2) transition-colors duration-150 hover:bg-white/5 hover:text-(--sp-ink-1)',
            collapsed ? 'mx-auto w-9 justify-center px-0' : 'px-2.5',
            DS_FOCUS_RING,
          )}
        >
          <MessageSquarePlus aria-hidden className="size-4 shrink-0 stroke-[1.7] text-(--sp-ink-3)" />
          {collapsed ? null : <span className="min-w-0 flex-1 truncate">Enviar comentarios</span>}
        </button>
      </DialogTrigger>

      <DialogContent className="max-h-[85dvh] overflow-y-auto">
        {sent !== undefined ? (
          <>
            <DialogHeader>
              <DialogTitle>Mensaje recibido</DialogTitle>
              <DialogDescription>Gracias por contárnoslo. Si vuelves a escribirnos sobre esto, menciona la referencia.</DialogDescription>
            </DialogHeader>
            <p role="status" className="text-[13px] text-(--sp-ink-2)">
              Referencia <span className="font-mono text-(--sp-ink-1) select-text">{sent}</span>
            </p>
            <DialogFooter>
              <DialogClose asChild>
                <Button type="button">Cerrar</Button>
              </DialogClose>
            </DialogFooter>
          </>
        ) : (
          <form
            className="grid min-w-0 gap-4"
            onSubmit={(event) => {
              event.preventDefault();
              if (ready && !send.isPending) send.mutate({ kind, message, contact, diagnostics: attached });
            }}
          >
            <DialogHeader>
              <DialogTitle>Enviar comentarios</DialogTitle>
              <DialogDescription>Cuéntanos un fallo o una idea. Lo lee el equipo de Studio, con ayuda de una IA.</DialogDescription>
            </DialogHeader>

            <fieldset disabled={send.isPending} className="grid min-w-0 gap-4">
              <SegmentedControl aria-label="Tipo de mensaje" value={kind} onValueChange={setKind} options={KINDS} fullWidth />

              <div className="grid gap-1.5">
                <label htmlFor={`${id}-message`} className="text-[13px] font-medium">{QUESTIONS[kind]}</label>
                <textarea
                  id={`${id}-message`}
                  value={message}
                  onChange={(event) => setMessage(event.target.value)}
                  maxLength={MAX_FEEDBACK_MESSAGE}
                  rows={5}
                  required
                  className={cn(
                    'w-full resize-y rounded-[var(--sp-radius-control)] border border-(--sp-hairline-strong) bg-(--sp-surface-card) px-2.5 py-2 text-[13px] text-(--sp-ink-1) hover:border-white/25 focus-visible:border-white/45',
                    DS_FOCUS_RING,
                  )}
                />
              </div>

              <div className="grid gap-1.5">
                <label htmlFor={`${id}-contact`} className="text-[13px] font-medium">Correo o Discord, si quieres respuesta (opcional)</label>
                <Input
                  id={`${id}-contact`}
                  value={contact}
                  onChange={(event) => setContact(event.target.value)}
                  maxLength={MAX_FEEDBACK_CONTACT}
                />
              </div>

              <div className="flex items-start justify-between gap-4">
                <div className="min-w-0">
                  <p id={`${id}-attach`} className="text-[13px] font-medium">Adjuntar registros técnicos</p>
                  <p className="text-xs leading-relaxed text-(--sp-ink-2)">
                    Ayudan a encontrar un fallo. Quitamos rutas, enlaces, correos y SteamID, pero puede quedar algún nombre. Míralos antes de enviar.
                  </p>
                </div>
                <Switch
                  checked={attach}
                  onCheckedChange={changeAttach}
                  aria-labelledby={`${id}-attach`}
                />
              </div>
            </fieldset>

            {attach ? (
              <DiagnosticsPreview found={attached} error={diagnostics.error} />
            ) : null}

            <p className="text-xs text-(--sp-ink-3)">
              También se envía la versión de Studio. En el buzón, los registros se borran a los 30 días y el mensaje, al año.
            </p>

            {send.error !== null ? (
              <p role="alert" className="text-[13px] text-(--sp-danger)">{send.error.message}</p>
            ) : null}

            <DialogFooter>
              <DialogClose asChild>
                <Button type="button" variant="ghost" disabled={send.isPending}>Cancelar</Button>
              </DialogClose>
              <Button type="submit" disabled={!ready} loading={send.isPending} loadingText="Enviando…">Enviar</Button>
            </DialogFooter>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}

function DiagnosticsPreview({
  found,
  error,
}: {
  readonly found: FeedbackDiagnostics | null;
  readonly error: Error | null;
}): ReactElement {
  if (error !== null) {
    return (
      <p role="alert" className="text-[13px] text-(--sp-danger)">
        {error.message} Puedes enviar el mensaje sin registros.
      </p>
    );
  }
  if (found === null) return <p role="status" className="text-xs text-(--sp-ink-2)">Leyendo registros…</p>;
  if (found.log === '' && found.supportCode === '') {
    return <p role="status" className="text-xs text-(--sp-ink-2)">No hay registros que adjuntar.</p>;
  }
  return (
    <div className="grid min-w-0 gap-1.5">
      <p className="text-xs font-medium text-(--sp-ink-2)">Esto es lo que se enviará</p>
      {found.supportCode !== '' ? (
        <p className="text-xs text-(--sp-ink-2)">
          Código de soporte <span className="font-mono text-(--sp-ink-1)">{found.supportCode}</span>
        </p>
      ) : null}
      {found.log !== '' ? (
        <pre
          tabIndex={0}
          aria-label="Registros que se enviarán"
          className={cn(
            'max-h-40 overflow-auto rounded-[var(--sp-radius-control)] border border-(--sp-hairline) bg-(--sp-surface-shell) p-2.5 font-mono text-xs whitespace-pre-wrap text-(--sp-ink-2) select-text [overflow-wrap:anywhere]',
            DS_FOCUS_RING,
          )}
        >
          {found.log}
        </pre>
      ) : null}
    </div>
  );
}
