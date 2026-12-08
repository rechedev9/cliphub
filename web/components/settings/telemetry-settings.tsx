'use client';

import type { ReactNode } from 'react';
import { RefreshCw } from 'lucide-react';
import { getDesktopSettingsBridge, type StudioTelemetryStatus } from '@/lib/desktop-settings';
import { useDesktopTelemetry, useUpdateDesktopTelemetryMutation } from '@/lib/studio-query/use-settings';
import { Badge } from '@/components/ds/badge';
import { Button } from '@/components/ds/button';
import { Surface } from '@/components/ds/surface';
import { Switch } from '@/components/ds/switch';
import { SettingsSection } from './settings-section';

const TELEMETRY_ROWS: ReadonlyArray<{ label: string; value: (status: StudioTelemetryStatus) => string }> = [
  { label: 'Código de soporte', value: (status) => status.supportCode },
  { label: 'Retención', value: (status) => `${status.retentionDays} días` },
  { label: 'Muestra de rendimiento', value: (status) => `${status.performanceSamplePercent} %` },
  { label: 'Embudo de uso', value: (status) => (status.usageEnabled ? 'Sin muestreo (pasos anónimos)' : 'Desactivado') },
  {
    label: 'Logs pendientes',
    value: (status) => (status.logDelivery ? `${Math.ceil(status.logDelivery.pendingBytes / 1024)} KB` : 'No disponible en esta versión'),
  },
  {
    label: 'Última recepción confirmada',
    value: (status) =>
      status.logDelivery?.lastAcknowledgedAt
        ? new Date(status.logDelivery.lastAcknowledgedAt).toLocaleString()
        : 'Sin confirmación',
  },
  {
    label: 'Registros perdidos o rechazados',
    value: (status) =>
      status.logDelivery
        ? String(status.logDelivery.droppedRecords + status.logDelivery.rejectedRecords)
        : 'No disponible',
  },
];

function statusBadge(status: StudioTelemetryStatus): { tone: 'success' | 'brand' | 'neutral'; label: string } {
  const usage = status.usageEnabled === true;
  if (status.enabled && usage) return { tone: 'success', label: 'Activado' };
  if (status.enabled || usage) return { tone: 'brand', label: 'Parcial' };
  return { tone: 'neutral', label: 'Desactivado' };
}

export function TelemetrySettings(): ReactNode {
  const bridge = getDesktopSettingsBridge();
  const telemetryQuery = useDesktopTelemetry();
  const updateMutation = useUpdateDesktopTelemetryMutation();
  const status = telemetryQuery.data;
  const unavailable = bridge === null || telemetryQuery.isError || status?.available === false;

  const badge = status?.available ? statusBadge(status) : null;
  const headerStatus = badge ? (
    <Badge tone={badge.tone} dot>
      {badge.label}
    </Badge>
  ) : null;

  let body: ReactNode;
  if (status?.available) {
    body = (
      <div className="flex flex-col gap-4">
        <Surface level="z1" radius="card" className="divide-y divide-(--sp-hairline) overflow-hidden">
          <div className="flex items-center justify-between gap-4 px-4 py-3">
            <div className="min-w-0">
              <p id="telemetry-switch-label" className="text-[13px] font-semibold text-(--sp-ink-1)">
                Enviar diagnósticos técnicos
              </p>
              <p className="text-xs text-(--sp-ink-2)">
                Logs filtrados, errores con contexto y muestra del 10 % de tiempos de ejecución, sin demos ni vídeos.
              </p>
            </div>
            <Switch
              checked={status.enabled}
              disabled={updateMutation.isPending}
              aria-labelledby="telemetry-switch-label"
              onCheckedChange={(enabled) => {
                void updateMutation.mutateAsync({ enabled }).catch(() => {});
              }}
            />
          </div>

          <div className="flex items-center justify-between gap-4 px-4 py-3">
            <div className="min-w-0">
              <p id="usage-telemetry-switch-label" className="text-[13px] font-semibold text-(--sp-ink-1)">
                Enviar uso del producto (embudo anónimo)
              </p>
              <p className="text-xs text-(--sp-ink-2)">
                Pasos del flujo (importar, crear trabajo, capturar, renderizar, exportar y publicar), sin datos personales ni muestreo.
              </p>
            </div>
            <Switch
              checked={status.usageEnabled === true}
              disabled={updateMutation.isPending}
              aria-labelledby="usage-telemetry-switch-label"
              onCheckedChange={(usageEnabled) => {
                void updateMutation.mutateAsync({ usageEnabled }).catch(() => {});
              }}
            />
          </div>
        </Surface>

        <Surface level="z1" radius="card" className="divide-y divide-(--sp-hairline) overflow-hidden">
          {TELEMETRY_ROWS.map((row) => (
            <div key={row.label} className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5">
              <span className="text-[13px] text-(--sp-ink-2)">{row.label}</span>
              <span className="font-mono text-xs text-(--sp-ink-1) tabular-nums">{row.value(status)}</span>
            </div>
          ))}
        </Surface>

        {status.logDelivery?.lastError ? (
          <p role="status" className="text-xs text-(--sp-warning)">
            No se ha confirmado la entrega de todos los logs. Consulta la última recepción y los registros perdidos o rechazados.
          </p>
        ) : null}

        {updateMutation.isError ? (
          <p role="alert" className="text-xs text-(--sp-danger)">
            No se pudo guardar la preferencia. Inténtalo de nuevo.
          </p>
        ) : null}

        <div>
          <Button
            type="button"
            variant="secondary"
            size="sm"
            loading={telemetryQuery.isFetching}
            loadingText="Actualizando…"
            onClick={() => void telemetryQuery.refetch()}
          >
            <RefreshCw aria-hidden className="size-3.5" />
            Actualizar estado
          </Button>
        </div>
      </div>
    );
  } else if (unavailable) {
    body = (
      <Surface level="z1" radius="card" className="px-4 py-3 text-[13px] text-(--sp-ink-2)">
        Los diagnósticos remotos solo están disponibles en una versión distribuida de la app de escritorio.
      </Surface>
    );
  } else {
    body = (
      <div role="status" aria-label="Leyendo configuración de diagnósticos" className="space-y-2.5">
        <div className="h-14 w-full animate-pulse rounded-[var(--sp-radius-card)] bg-(--sp-surface-elevated)" />
        <div className="h-48 w-full animate-pulse rounded-[var(--sp-radius-card)] bg-(--sp-surface-elevated)" />
      </div>
    );
  }

  return (
    <SettingsSection
      id="telemetry-settings"
      title="Telemetría y diagnósticos"
      description="Diagnósticos técnicos (logs filtrados, errores y tiempos) y embudo anónimo de uso. Se ocultan rutas, credenciales, correos y SteamID, y no se adjuntan demos ni vídeos."
      status={headerStatus}
    >
      {body}
    </SettingsSection>
  );
}
