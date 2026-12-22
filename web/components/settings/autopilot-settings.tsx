'use client';

import type { ReactNode } from 'react';
import { getDesktopSettingsBridge } from '@/lib/desktop-settings';
import {
  useAutopilotSettings,
  useScanAutopilotMutation,
  useUpdateAutopilotSettingsMutation,
} from '@/lib/studio-query/use-autopilot';
import {
  useDesktopStartupSettings,
  useUpdateDesktopStartupSettingsMutation,
} from '@/lib/studio-query/use-settings';
import { Badge } from '@/components/ds/badge';
import { Button } from '@/components/ds/button';
import { Select } from '@/components/ds/select';
import { Surface } from '@/components/ds/surface';
import { Switch } from '@/components/ds/switch';
import { SettingsSection } from './settings-section';

const SCAN_INTERVAL_OPTIONS = [10, 15, 30, 60] as const;

export function AutopilotSettings(): ReactNode {
  const bridge = getDesktopSettingsBridge();
  const autopilotQuery = useAutopilotSettings();
  const updateAutopilot = useUpdateAutopilotSettingsMutation();
  const scanNow = useScanAutopilotMutation();
  const startupQuery = useDesktopStartupSettings();
  const updateStartup = useUpdateDesktopStartupSettingsMutation();

  const autopilot = autopilotQuery.data;
  const startup = startupQuery.data;
  const desktopUnavailable = bridge?.getStartupSettings === undefined || startupQuery.isError || startup === null;

  let startupSection: ReactNode = null;
  if (desktopUnavailable) {
    startupSection = (
      <Surface level="z1" radius="card" className="px-4 py-3 text-[13px] text-(--sp-ink-2)">
        La bandeja del sistema, el inicio con Windows y las notificaciones solo están disponibles en la app de escritorio.
      </Surface>
    );
  } else if (startup) {
    startupSection = (
      <>
        <AutopilotSwitchRow
          id="startup-close-to-tray"
          label="Minimizar a la bandeja del sistema al cerrar"
          help="Mantiene Studio y los renders en curso activos en segundo plano. Usa Salir en la bandeja para cerrar del todo."
          checked={startup.closeToTray}
          disabled={updateStartup.isPending}
          onCheckedChange={(closeToTray) => {
            void updateStartup.mutateAsync({ closeToTray }).catch(() => {});
          }}
        />
        <AutopilotSwitchRow
          id="startup-launch-at-login"
          label="Abrir al iniciar Windows"
          help="Inicia Studio automáticamente cuando arrancas sesión en Windows."
          checked={startup.launchAtLogin}
          disabled={updateStartup.isPending}
          onCheckedChange={(launchAtLogin) => {
            void updateStartup.mutateAsync({ launchAtLogin }).catch(() => {});
          }}
        />
        <AutopilotSwitchRow
          id="startup-notifications"
          label="Notificaciones diarias agrupadas"
          help="Muestra como máximo un aviso al día en Windows cuando se detecten partidas nuevas."
          checked={startup.notificationsEnabled}
          disabled={updateStartup.isPending}
          onCheckedChange={(notificationsEnabled) => {
            void updateStartup.mutateAsync({ notificationsEnabled }).catch(() => {});
          }}
        />
      </>
    );
  }

  return (
    <SettingsSection
      id="autopilot"
      title="Piloto automático"
      description="Studio revisa periódicamente tus historiales de Steam y jugadores seguidos de FACEIT para avisarte en Inicio cuando haya partidas nuevas. Nunca descarga demos ni abre CS2 sin tu clic."
      status={
        autopilot ? (
          <Badge tone={autopilot.enabled ? 'success' : 'neutral'} dot>
            {autopilot.enabled ? 'Activo' : 'Pausado'}
          </Badge>
        ) : null
      }
    >
      <div className="flex flex-col gap-3">
        {autopilot ? (
          <>
            <AutopilotSwitchRow
              id="autopilot-enabled"
              label="Detectar partidas nuevas automáticamente"
              help="Comprueba tus partidas recientes de Steam y FACEIT en segundo plano."
              checked={autopilot.enabled}
              disabled={updateAutopilot.isPending}
              onCheckedChange={(enabled) => {
                void updateAutopilot.mutateAsync({ ...autopilot, enabled }).catch(() => {});
              }}
            />
            <Surface level="z1" radius="card" className="flex items-center justify-between gap-4 px-4 py-3">
              <div className="min-w-0 space-y-0.5">
                <span id="autopilot-interval-label" className="block text-[13px] font-semibold text-(--sp-ink-1)">
                  Frecuencia de búsqueda
                </span>
                <p className="text-xs leading-relaxed text-(--sp-ink-2)">
                  Cada cuántos minutos comprobar si hay partidas nuevas.
                </p>
              </div>
              <div className="flex shrink-0 items-center gap-2">
                <Button
                  type="button"
                  variant="secondary"
                  loading={scanNow.isPending}
                  loadingText="Buscando…"
                  onClick={() => scanNow.mutate()}
                >
                  Buscar ahora
                </Button>
                <Select
                  aria-labelledby="autopilot-interval-label"
                  className="w-36"
                  value={String(autopilot.scanIntervalMinutes)}
                  disabled={updateAutopilot.isPending || !autopilot.enabled}
                  onChange={(event) => {
                    const nextInterval = Number(event.target.value);
                    void updateAutopilot.mutateAsync({ ...autopilot, scanIntervalMinutes: nextInterval }).catch(() => {});
                  }}
                >
                  {SCAN_INTERVAL_OPTIONS.map((minutes) => (
                    <option key={minutes} value={String(minutes)}>
                      Cada {minutes} min
                    </option>
                  ))}
                </Select>
              </div>
            </Surface>
          </>
        ) : (
          <Surface level="z1" radius="card" className="px-4 py-3 text-[13px] text-(--sp-ink-2)">
            {autopilotQuery.isLoading
              ? 'Leyendo configuración de Piloto automático…'
              : 'No se pudo leer la configuración del servicio local.'}
          </Surface>
        )}

        {scanNow.isError ? (
          <p role="alert" className="text-xs text-(--sp-danger)">
            No se pudo buscar partidas nuevas en este momento.
          </p>
        ) : null}
        {scanNow.isSuccess ? <ScanResult warnings={scanNow.data.warnings} /> : null}

        {startupSection}

        {updateAutopilot.isError || updateStartup.isError ? (
          <p role="alert" className="text-xs text-(--sp-danger)">
            No se pudo guardar el cambio. Inténtalo de nuevo.
          </p>
        ) : null}
      </div>
    </SettingsSection>
  );
}

function ScanResult({ warnings }: { readonly warnings: readonly string[] }): ReactNode {
  if (warnings.length === 0) {
    return (
      <p role="status" className="text-xs text-(--sp-ink-2)">
        Búsqueda terminada. Las partidas nuevas aparecen en Inicio.
      </p>
    );
  }
  return (
    <div role="alert" className="text-xs text-(--sp-danger)">
      {warnings.some((warning) => warning.startsWith('steam')) ? (
        <p>No se pudieron consultar tus partidas de Steam. Inténtalo de nuevo más tarde.</p>
      ) : null}
      {warnings.some((warning) => warning.startsWith('faceit')) ? (
        <p>No se pudieron consultar las partidas de FACEIT. Inténtalo de nuevo más tarde.</p>
      ) : null}
    </div>
  );
}

function AutopilotSwitchRow({
  id,
  label,
  help,
  checked,
  disabled,
  onCheckedChange,
}: {
  readonly id: string;
  readonly label: string;
  readonly help: string;
  readonly checked: boolean;
  readonly disabled: boolean;
  readonly onCheckedChange: (checked: boolean) => void;
}): ReactNode {
  return (
    <Surface level="z1" radius="card" className="flex items-center justify-between gap-4 px-4 py-3">
      <div className="min-w-0 space-y-0.5">
        <span id={`${id}-label`} className="block text-[13px] font-semibold text-(--sp-ink-1)">
          {label}
        </span>
        <p className="text-xs leading-relaxed text-(--sp-ink-2)">{help}</p>
      </div>
      <Switch
        checked={checked}
        disabled={disabled}
        aria-labelledby={`${id}-label`}
        onCheckedChange={onCheckedChange}
      />
    </Surface>
  );
}
