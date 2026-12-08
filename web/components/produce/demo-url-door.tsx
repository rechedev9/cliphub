'use client';

import { useState, type FormEvent, type ReactNode } from 'react';
import { useRouter } from 'next/navigation';
import { Link2, X } from 'lucide-react';
import { demoUrlErrorMessage, validateDemoImportUrl } from '@/lib/api/demo-url';
import { flowHref, type ProduceFormat } from '@/lib/clips/routes';
import { useImportDemoUrlMutation } from '@/lib/studio-query/use-demos';
import { Button } from '@/components/ds/button';
import { Input } from '@/components/ds/input';
import { Surface } from '@/components/ds/surface';

export function DemoUrlDoor({
  format,
  onClose,
}: {
  format: ProduceFormat;
  onClose: () => void;
}): ReactNode {
  const router = useRouter();
  const importMutation = useImportDemoUrlMutation();
  const [url, setUrl] = useState('');
  const [error, setError] = useState<string | null>(null);

  async function onSubmit(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    const check = validateDemoImportUrl(url);
    if (!check.ok) {
      setError(check.message);
      return;
    }
    setError(null);
    try {
      const result = await importMutation.mutateAsync({ url: check.url });
      router.push(flowHref(format, { job: result.id }));
    } catch (err) {
      setError(demoUrlErrorMessage(err));
    }
  }

  return (
    <Surface
      level="z3"
      radius="card"
      id="url-import"
      aria-labelledby="url-import-title"
      className="flex flex-col gap-3 p-4"
    >
      <div className="flex items-center justify-between gap-3">
        <h2 id="url-import-title" className="text-[14px] font-semibold text-(--sp-ink-1)">
          Importar desde URL
        </h2>
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          aria-label="Cerrar la importación desde URL"
          onClick={onClose}
        >
          <X aria-hidden />
        </Button>
      </div>
      <p className="text-xs leading-relaxed text-(--sp-ink-2)">
        Pega el enlace HTTPS directo a una demo (.dem o .dem.zst) para descargarla y analizarla en este PC.
      </p>
      <form onSubmit={(event) => void onSubmit(event)} className="flex flex-col gap-2 sm:flex-row" noValidate>
        <Input
          type="url"
          value={url}
          onChange={(event) => setUrl(event.target.value)}
          placeholder="https://.../partida.dem.zst"
          aria-label="URL de la demo"
          disabled={importMutation.isPending}
          autoComplete="off"
          spellCheck={false}
        />
        <Button
          type="submit"
          variant="primary"
          size="md"
          loading={importMutation.isPending}
          loadingText="Descargando…"
          disabled={url.trim() === ''}
        >
          <Link2 aria-hidden className="size-4" />
          Importar
        </Button>
      </form>
      {error ? (
        <p role="alert" className="text-xs text-(--sp-danger)">
          {error}
        </p>
      ) : null}
    </Surface>
  );
}
