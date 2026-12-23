'use client';

import type { ReactNode } from 'react';
import { PRODUCT_NAME } from '@/lib/product-name';
import { formatBytes } from '@/lib/storage';
import { useChangeDesktopDataFolderMutation, useDesktopDataFolder } from '@/lib/studio-query/use-settings';
import { Button } from '@/components/ds/button';
import { Surface } from '@/components/ds/surface';
import { SettingsSection } from './settings-section';

export function DataFolderSettings(): ReactNode {
  const query = useDesktopDataFolder();
  const change = useChangeDesktopDataFolderMutation();
  const data = query.data;
  const error = change.isError ? 'No se pudo cambiar la carpeta de datos.' : change.data;

  let body: ReactNode;
  if (query.isLoading && data === undefined) {
    body = (
      <div role="status" aria-label="Midiendo la carpeta de datos" className="h-20 w-full animate-pulse rounded-[var(--sp-radius-card)] bg-(--sp-surface-elevated)" />
    );
  } else if (query.isError && !data) {
    body = (
      <Surface level="z1" radius="card" className="flex flex-col items-start gap-2 px-4 py-3">
        <p role="alert" className="text-[13px] text-(--sp-danger)">
          {query.error.message}
        </p>
        <Button type="button" variant="secondary" size="sm" disabled={query.isFetching} onClick={() => void query.refetch()}>
          Reintentar
        </Button>
      </Surface>
    );
  } else if (!data) {
    body = (
      <Surface level="z1" radius="card" className="px-4 py-3 text-[13px] text-(--sp-ink-2)">
        La carpeta de datos solo se puede ver y cambiar en la app de escritorio, en su última versión.
      </Surface>
    );
  } else {
    body = (
      <div className="flex flex-col gap-3">
        <FolderCard title="Carpeta actual" folder={data.folder} sizeBytes={data.sizeBytes}>
          <Button type="button" variant="secondary" size="sm" disabled={change.isPending} onClick={() => change.mutate('choose')}>
            Elegir otra carpeta
          </Button>
        </FolderCard>
        {data.original ? (
          <FolderCard title="Copia original" folder={data.original.folder} sizeBytes={data.original.sizeBytes}>
            <Button type="button" variant="destructive" size="sm" disabled={change.isPending} onClick={() => change.mutate('delete-original')}>
              Borrar la copia original
            </Button>
          </FolderCard>
        ) : null}
        {error ? (
          <p role="alert" className="text-xs text-(--sp-danger)">
            {error}
          </p>
        ) : null}
      </div>
    );
  }

  return (
    <SettingsSection
      id="data-folder"
      title="Carpeta de datos"
      description={`Partidas, vídeos, capturas y música. Puedes moverlos a otro disco: ${PRODUCT_NAME} copia, comprueba la copia y conserva la carpeta original hasta que la borres.`}
    >
      {body}
    </SettingsSection>
  );
}

type FolderCardProps = {
  title: string;
  folder: string;
  sizeBytes: number;
  children: ReactNode;
};

function FolderCard({ title, folder, sizeBytes, children }: FolderCardProps): ReactNode {
  return (
    <Surface level="z1" radius="card" className="flex flex-col items-start gap-2 px-4 py-3">
      <div className="flex w-full items-center justify-between gap-3">
        <span className="text-[13px] font-semibold text-(--sp-ink-1)">{title}</span>
        <span className="text-[13px] tabular-nums text-(--sp-ink-2)">{formatBytes(sizeBytes)}</span>
      </div>
      <p className="w-full break-all font-mono text-xs text-(--sp-ink-2)">{folder}</p>
      {children}
    </Surface>
  );
}
