'use client';

import { useEffect, useState, type ReactElement } from 'react';
import { Activity, ShieldCheck } from 'lucide-react';
import { reportTelemetryNotice } from '@/lib/app-tour-state';
import { getDesktopSettingsBridge, type StudioTelemetryStatus } from '@/lib/desktop-settings';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Switch } from '@/components/ui/switch';
import { BRAND_NAME } from '@/lib/product-name';

export function TelemetryNotice(): ReactElement | null {
  const [status, setStatus] = useState<StudioTelemetryStatus | null>(null);
  const [diagnosticsEnabled, setDiagnosticsEnabled] = useState(true);
  const [usageEnabled, setUsageEnabled] = useState(true);
  const [pending, setPending] = useState<'save' | 'disable' | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const bridge = getDesktopSettingsBridge();
    if (bridge === null) {
      reportTelemetryNotice('settled');
      return;
    }
    void bridge.getTelemetry().then((next) => {
      setStatus(next);
      setDiagnosticsEnabled(next.enabled);
      setUsageEnabled(next.usageEnabled ?? true);
    }).catch(() => {
      setFailed(true);
      reportTelemetryNotice('settled');
    });
  }, []);

  const showing = status !== null && status.available && !status.noticeAcknowledged;

  useEffect(() => {
    if (status !== null) reportTelemetryNotice(showing ? 'open' : 'settled');
  }, [status, showing]);

  if (!showing) return null;

  const choose = (action: 'save' | 'disable', enabled: boolean, usage: boolean): void => {
    const bridge = getDesktopSettingsBridge();
    if (bridge === null) return;
    setPending(action);
    setFailed(false);
    void bridge.updateTelemetry({ enabled, usageEnabled: usage })
      .then(setStatus)
      .catch(() => setFailed(true))
      .finally(() => setPending(null));
  };

  return (
    <Dialog open>
      <DialogContent showCloseButton={false} aria-describedby="telemetry-notice-description">
        <DialogHeader>
          <div className="mb-2 flex items-center gap-3 text-fg-2">
            <span className="grid size-10 place-items-center rounded-md border border-primary/50 bg-surface-3">
              <Activity className="size-5" aria-hidden />
            </span>
            <span className="text-meta font-medium">Telemetría local-first</span>
          </div>
          <DialogTitle>Ayuda a mejorar {BRAND_NAME}</DialogTitle>
          <DialogDescription id="telemetry-notice-description">
            Puedes elegir por separado si compartes diagnósticos técnicos o el embudo anónimo de uso. Ambos son opcionales y se eliminan a los 30 días.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-2.5">
          <div className="flex items-start justify-between gap-4 rounded-md border border-border bg-surface-3 p-3.5">
            <div className="min-w-0">
              <p id="notice-diagnostics-label" className="text-body-sm font-medium text-fg-1">
                Diagnósticos técnicos
              </p>
              <p className="mt-0.5 text-meta text-fg-2">
                Logs técnicos filtrados, errores con su contexto y una muestra del 10 % de los tiempos de ejecución.
              </p>
            </div>
            <Switch
              checked={diagnosticsEnabled}
              disabled={pending !== null}
              aria-labelledby="notice-diagnostics-label"
              onCheckedChange={setDiagnosticsEnabled}
            />
          </div>

          <div className="flex items-start justify-between gap-4 rounded-md border border-border bg-surface-3 p-3.5">
            <div className="min-w-0">
              <p id="notice-usage-label" className="text-body-sm font-medium text-fg-1">
                Uso del producto (embudo anónimo)
              </p>
              <p className="mt-0.5 text-meta text-fg-2">
                Pasos del flujo (importar demo, crear trabajo, capturar, renderizar, exportar y preparar publicación), sin datos personales ni muestreo.
              </p>
            </div>
            <Switch
              checked={usageEnabled}
              disabled={pending !== null}
              aria-labelledby="notice-usage-label"
              onCheckedChange={setUsageEnabled}
            />
          </div>
        </div>

        <div className="rounded-md border border-border bg-surface-3 p-3.5 text-body-sm text-fg-2">
          <p className="flex items-start gap-2">
            <ShieldCheck className="mt-0.5 size-4 shrink-0 text-success" aria-hidden />
            Se ocultan rutas, credenciales, correos y SteamID en los errores. No se adjuntan demos, vídeos ni archivos multimedia. Puedes cambiarlo después en Ajustes.
          </p>
          <p className="mt-2.5 text-meta text-fg-3">
            Código de soporte · <span className="font-mono">{status.supportCode}</span>
          </p>
        </div>

        {failed ? (
          <p role="alert" className="text-body-sm text-destructive">
            No se pudo guardar tu elección. No se enviará nada hasta poder guardarla.
          </p>
        ) : null}

        <DialogFooter>
          <Button
            type="button"
            variant="ghost"
            disabled={pending !== null}
            loading={pending === 'disable'}
            loadingText="Desactivando"
            onClick={() => choose('disable', false, false)}
          >
            Desactivar todo
          </Button>
          <Button
            type="button"
            disabled={pending !== null}
            loading={pending === 'save'}
            loadingText="Guardando"
            onClick={() => choose('save', diagnosticsEnabled, usageEnabled)}
          >
            Guardar preferencias
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
