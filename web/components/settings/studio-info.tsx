'use client';

import type { ReactNode } from 'react';
import { getDesktopSettingsBridge, type StudioAppInfo } from '@/lib/desktop-settings';
import { PRODUCT_NAME } from '@/lib/product-name';
import { useDesktopAppInfo } from '@/lib/studio-query/use-settings';
import { Surface } from '@/components/ds/surface';
import { PlaybackDiagnostics } from './playback-diagnostics';
import { SettingsSection } from './settings-section';
import { UpdateCheck } from './update-check';

const INFO_ROWS: ReadonlyArray<{ key: keyof StudioAppInfo; label: string }> = [
  { key: 'version', label: 'Versión' },
  { key: 'build', label: 'Build' },
  { key: 'electronVersion', label: 'Electron' },
  { key: 'chromiumVersion', label: 'Chromium' },
];

export function StudioInfo(): ReactNode {
  const bridge = getDesktopSettingsBridge();
  const appInfoQuery = useDesktopAppInfo();
  const info = appInfoQuery.data;
  const unavailable = bridge === null || appInfoQuery.isError;

  let body: ReactNode;
  if (info) {
    body = (
      <Surface level="z1" radius="card" className="divide-y divide-(--sp-hairline) overflow-hidden">
        {INFO_ROWS.map((row) => (
          <div key={row.key} className="flex items-center justify-between gap-4 px-4 py-2.5">
            <span className="text-[13px] text-(--sp-ink-2)">{row.label}</span>
            <span className="font-mono text-xs text-(--sp-ink-1) tabular-nums">{info[row.key]}</span>
          </div>
        ))}
      </Surface>
    );
  } else if (unavailable) {
    body = (
      <Surface level="z1" radius="card" className="px-4 py-3 text-[13px] text-(--sp-ink-2)">
        La versión instalada solo está disponible dentro de la app de escritorio.
      </Surface>
    );
  } else {
    body = (
      <div role="status" aria-label="Leyendo versión instalada" className="space-y-2">
        {INFO_ROWS.map((row) => (
          <div key={row.key} className="h-10 w-full animate-pulse rounded-[var(--sp-radius-control)] bg-(--sp-surface-elevated)" />
        ))}
      </div>
    );
  }

  return (
    <SettingsSection
      id="studio"
      title="Actualizaciones e información"
      description={`Versión instalada de ${PRODUCT_NAME} y diagnóstico del motor de vídeo.`}
    >
      {body}
      <UpdateCheck />
      <PlaybackDiagnostics />
    </SettingsSection>
  );
}
