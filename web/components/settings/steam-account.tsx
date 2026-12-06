'use client';

import { useId, useState, type FormEvent, type ReactNode } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  steamAccountFailure,
  validateSteamAccountInput,
  type SteamAccount as SteamAccountState,
  type SteamAccountField,
  type SteamAccountFieldErrors,
} from '@/lib/api/steam-account';
import { importShareCode, type SteamImportResult } from '@/lib/api/steam-import';
import { SHORTS_HREF } from '@/lib/clips/routes';
import { BRAND_NAME } from '@/lib/product-name';
import {
  useClearSteamAccountMutation,
  useImportShareCodeMutation,
  useSaveSteamAccountMutation,
  useSteamAccount,
  useSyncSteamMatchesMutation,
} from '@/lib/studio-query/use-settings';
import { Badge } from '@/components/ds/badge';
import { Button, DS_FOCUS_RING } from '@/components/ds/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ds/dialog';
import { Input } from '@/components/ds/input';
import { Surface } from '@/components/ds/surface';
import { cn } from '@/lib/utils';
import { SettingsSection } from './settings-section';

const STEAM_AUTH_CODE_URL = 'https://help.steampowered.com/en/wizard/HelpWithGameIssue/?appid=730&issueid=128';
const STEAM_API_KEY_URL = 'https://steamcommunity.com/dev/apikey';

export function SteamAccount(): ReactNode {
  const router = useRouter();
  const accountQuery = useSteamAccount();
  const saveMutation = useSaveSteamAccountMutation();
  const clearMutation = useClearSteamAccountMutation();
  const syncMutation = useSyncSteamMatchesMutation();
  const importMutation = useImportShareCodeMutation();

  const [error, setError] = useState<string | undefined>();
  const [downloadingCode, setDownloadingCode] = useState<string | null>(null);
  const [downloadModalCode, setDownloadModalCode] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<SteamAccountFieldErrors>({});
  const syncHintId = useId();

  const result = accountQuery.data;
  const account: SteamAccountState | null = result?.kind === 'ok' ? result.account : null;
  const offline = result?.kind === 'offline' || accountQuery.isError;
  const loadFailure = result?.kind === 'failed' ? steamAccountFailure(result, 'load').message : undefined;
  const displayError = error ?? loadFailure;

  function clearFieldError(field: SteamAccountField): void {
    setFieldErrors((current) => {
      if (current[field] === undefined) return current;
      const next = { ...current };
      delete next[field];
      return next;
    });
  }

  function showFailure(failure: { message: string; code?: string }, action: 'save' | 'sync' | 'clear'): void {
    const mapped = steamAccountFailure(failure, action);
    if (mapped.field) {
      setFieldErrors((current) => ({ ...current, [mapped.field as SteamAccountField]: mapped.message }));
      return;
    }
    setError(mapped.message);
  }

  async function onSave(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const input = {
      steamId: String(form.get('steamId') ?? ''),
      authCode: String(form.get('authCode') ?? ''),
      apiKey: String(form.get('apiKey') ?? ''),
      knownCode: String(form.get('knownCode') ?? ''),
    };
    setError(undefined);
    const invalid = validateSteamAccountInput(input, account);
    setFieldErrors(invalid);
    if (Object.keys(invalid).length > 0) return;

    const saved = await saveMutation.mutateAsync(input);
    if (saved.kind === 'ok' || saved.kind === 'offline') return;
    showFailure(saved, 'save');
  }

  async function onSync(): Promise<void> {
    setError(undefined);
    const synced = await syncMutation.mutateAsync();
    if (synced.kind === 'ok' || synced.kind === 'offline') return;
    showFailure(synced, 'sync');
  }

  async function onClear(): Promise<void> {
    setError(undefined);
    const cleared = await clearMutation.mutateAsync();
    if (cleared.kind === 'ok') return;
    if (cleared.kind === 'offline') {
      setError('El servicio local no está en marcha.');
      return;
    }
    showFailure(cleared, 'clear');
  }

  async function onDownload(code: string): Promise<void> {
    setDownloadingCode(code);
    setError(undefined);
    try {
      const outcome = await importMutation.mutateAsync({ code });
      if (outcome.kind === 'queued') {
        router.push(SHORTS_HREF);
        return;
      }
      if (outcome.kind === 'needCredentials') {
        setDownloadModalCode(code);
        return;
      }
      if (outcome.kind === 'offline') {
        setError('El servicio local no está en marcha.');
        return;
      }
      setError(outcome.message);
    } finally {
      setDownloadingCode(null);
    }
  }

  let status: ReactNode;
  if (accountQuery.isLoading && result === undefined) {
    status = <Badge tone="neutral">Comprobando…</Badge>;
  } else if (offline) {
    status = <Badge tone="warning">Sin datos</Badge>;
  } else if (account?.historyConfigured) {
    status = <Badge tone="success" dot>Historial conectado</Badge>;
  } else {
    status = <Badge tone="neutral">Sin configurar</Badge>;
  }

  return (
    <SettingsSection
      id="steam"
      title="Cuenta Steam"
      description={
        <>
          Solo hace falta para importar partidas desde tu cuenta; puedes cargar demos y MP4 sin configurarlo. El código de autenticación lista tus partidas recientes: no es tu contraseña y se revoca desde Steam.
        </>
      }
      status={status}
    >
      <form key={account?.steamId ?? 'empty'} onSubmit={(event) => void onSave(event)} className="flex flex-col gap-4">
        <SteamField
          label="SteamID64"
          hint="El número de 17 cifras de tu perfil, o la URL /profiles/…"
          error={fieldErrors.steamId}
        >
          {(control) => (
            <Input
              {...control}
              name="steamId"
              onChange={() => clearFieldError('steamId')}
              defaultValue={account?.steamId ?? ''}
              autoComplete="off"
              spellCheck={false}
              className="font-mono"
            />
          )}
        </SteamField>

        <SteamField
          label="Código de autenticación"
          hint={
            <>
              Lo sacas en{' '}
              <a
                href={STEAM_AUTH_CODE_URL}
                target="_blank"
                rel="noreferrer"
                className={cn('text-(--sp-ink-1) underline decoration-(--sp-hairline-strong) underline-offset-4 hover:decoration-white', DS_FOCUS_RING)}
              >
                el asistente de Steam
              </a>
              . {account?.authCodeSet ? 'Ya hay uno guardado; déjalo vacío para no cambiarlo.' : null}
            </>
          }
          error={fieldErrors.authCode}
        >
          {(control) => (
            <Input
              {...control}
              name="authCode"
              onChange={() => clearFieldError('authCode')}
              autoComplete="off"
              spellCheck={false}
              className="font-mono"
              placeholder="AAAA-AAAAA-AAAA"
            />
          )}
        </SteamField>

        <SteamField
          label="Clave de la Web API"
          hint={
            <>
              Valve la exige para enumerar códigos.{' '}
              <a
                href={STEAM_API_KEY_URL}
                target="_blank"
                rel="noreferrer"
                className={cn('text-(--sp-ink-1) underline decoration-(--sp-hairline-strong) underline-offset-4 hover:decoration-white', DS_FOCUS_RING)}
              >
                steamcommunity.com/dev/apikey
              </a>
              . {account?.apiKeySet ? 'Ya hay una guardada; déjala vacía para no cambiarla.' : null}
            </>
          }
          error={fieldErrors.apiKey}
        >
          {(control) => (
            <Input
              {...control}
              name="apiKey"
              type="password"
              autoComplete="off"
              onChange={() => clearFieldError('apiKey')}
            />
          )}
        </SteamField>

        <SteamField
          label="Un código de partida conocido"
          hint="El primero que copies de CS2. Sirve para arrancar la cadena."
          error={fieldErrors.knownCode}
        >
          {(control) => (
            <Input
              {...control}
              name="knownCode"
              onChange={() => clearFieldError('knownCode')}
              defaultValue={account?.knownCode ?? ''}
              autoComplete="off"
              spellCheck={false}
              className="font-mono"
              placeholder="CSGO-"
            />
          )}
        </SteamField>

        {displayError ? (
          <p role="alert" className="text-xs text-(--sp-danger)">
            {displayError}
          </p>
        ) : null}

        <div className="flex flex-col gap-2">
          <div className="flex flex-wrap gap-2.5">
            <Button type="submit" variant="primary" loading={saveMutation.isPending} loadingText="Guardando…">
              Guardar
            </Button>
            <Button
              type="button"
              variant="secondary"
              disabled={!account?.historyConfigured}
              aria-describedby={account?.historyConfigured ? undefined : syncHintId}
              loading={syncMutation.isPending}
              loadingText="Sincronizando…"
              onClick={() => void onSync()}
            >
              Sincronizar partidas
            </Button>
            {account?.historyConfigured ? (
              <Button
                type="button"
                variant="ghost"
                loading={clearMutation.isPending}
                onClick={() => void onClear()}
              >
                Desconectar
              </Button>
            ) : null}
          </div>
          {account?.historyConfigured ? null : (
            <p id={syncHintId} className="text-xs text-(--sp-ink-3)">
              Guarda primero tu SteamID64, el código de autenticación y la clave de la Web API para sincronizar tus partidas.
            </p>
          )}
        </div>
      </form>

      {account && account.matches.length > 0 ? (
        <Surface level="z1" radius="card" className="overflow-hidden">
          <ol className="divide-y divide-(--sp-hairline)">
            {account.matches.map((match) => (
              <li key={match.shareCode} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
                <div className="min-w-0 flex-1">
                  <p className="text-[13px] font-medium text-(--sp-ink-1) tabular-nums">Partida {match.matchId}</p>
                  <p className="truncate font-mono text-xs text-(--sp-ink-3)">{match.shareCode}</p>
                </div>
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  loading={downloadingCode === match.shareCode}
                  loadingText="Encolando…"
                  onClick={() => void onDownload(match.shareCode)}
                >
                  Descargar
                </Button>
              </li>
            ))}
          </ol>
        </Surface>
      ) : null}

      <Surface level="z1" radius="card" className="px-4 py-3 text-xs leading-relaxed text-(--sp-ink-2)">
        {account?.gcConfigured
          ? `La sesión de descarga ya está lista en este PC. ${BRAND_NAME} solo la abre cuando pulsas Descargar.`
          : 'La primera descarga te pedirá usuario, contraseña y Steam Guard. No se escriben a disco.'}{' '}
        Si estás jugando, Steam te echará de la partida. Tras pulsar Descargar, Studio te lleva a{' '}
        <Link
          href={SHORTS_HREF}
          className={cn('text-(--sp-ink-1) underline decoration-(--sp-hairline-strong) underline-offset-4 hover:decoration-white', DS_FOCUS_RING)}
        >
          Shorts
        </Link>
        : la demo sale en tu biblioteca cuando termina de bajar.
      </Surface>

      <SteamCredentialsDialog
        open={downloadModalCode !== null}
        code={downloadModalCode ?? ''}
        onOpenChange={(open) => {
          if (!open) setDownloadModalCode(null);
        }}
        onQueued={() => {
          router.push(SHORTS_HREF);
        }}
      />
    </SettingsSection>
  );
}

function SteamField({
  label,
  hint,
  error,
  children,
}: {
  label: string;
  hint?: ReactNode;
  error?: string;
  children: (control: {
    id: string;
    'aria-invalid': boolean;
    'aria-describedby': string | undefined;
  }) => ReactNode;
}): ReactNode {
  const id = useId();
  const hintId = `${id}-hint`;
  const errorId = `${id}-error`;
  const describedBy = [hint ? hintId : null, error ? errorId : null].filter(Boolean).join(' ') || undefined;

  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={id} className="text-[13px] font-medium text-(--sp-ink-1)">
        {label}
      </label>
      {children({ id, 'aria-invalid': Boolean(error), 'aria-describedby': describedBy })}
      {hint ? (
        <p id={hintId} className="text-xs text-(--sp-ink-3)">
          {hint}
        </p>
      ) : null}
      {error ? (
        <p id={errorId} role="alert" className="text-xs text-(--sp-danger)">
          {error}
        </p>
      ) : null}
    </div>
  );
}

function SteamCredentialsDialog({
  open,
  code,
  onOpenChange,
  onQueued,
}: {
  open: boolean;
  code: string;
  onOpenChange: (open: boolean) => void;
  onQueued: (jobId: string) => void;
}): ReactNode {
  const [error, setError] = useState<string | undefined>();
  const [pending, setPending] = useState(false);

  async function onSubmit(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const username = String(form.get('username') ?? '').trim();
    const password = String(form.get('password') ?? '');
    const guard = String(form.get('guard') ?? '').trim();
    if (username === '' || password === '' || guard === '') {
      setError('Hacen falta usuario, contraseña y Steam Guard.');
      return;
    }
    setPending(true);
    setError(undefined);
    const outcome = await importShareCode(code, { username, password, guard });
    setPending(false);
    handleResult(outcome);
  }

  function handleResult(outcome: SteamImportResult): void {
    if (outcome.kind === 'queued') {
      onOpenChange(false);
      onQueued(outcome.id);
      return;
    }
    if (outcome.kind === 'offline') {
      setError(`El servicio local de ${BRAND_NAME} no está en marcha.`);
      return;
    }
    if (outcome.kind === 'needCredentials') {
      setError('Steam no aceptó esa sesión. Revisa usuario, contraseña y Steam Guard.');
      return;
    }
    setError(outcome.message);
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Descargar esta demo</DialogTitle>
          <DialogDescription>
            Valve solo entrega la demo si {BRAND_NAME} abre una sesión corta con tu cuenta. Si estás en una partida de CS2, Steam te echará de ella.
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={(event) => void onSubmit(event)} className="flex flex-col gap-4">
          <SteamField label="Usuario de Steam" error={error}>
            {(control) => <Input {...control} name="username" autoComplete="off" spellCheck={false} />}
          </SteamField>
          <SteamField label="Contraseña">
            {(control) => <Input {...control} name="password" type="password" autoComplete="off" />}
          </SteamField>
          <SteamField label="Steam Guard" hint="El código de la app o el correo, solo para esta descarga.">
            {(control) => <Input {...control} name="guard" autoComplete="one-time-code" spellCheck={false} />}
          </SteamField>
          <DialogFooter>
            <Button type="submit" variant="primary" loading={pending} loadingText="Conectando">
              Descargar
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
