import type { TelemetryErrorInput } from './telemetry-client.ts';
import { PRODUCT_NAME } from './product-name.ts';

export interface BlockedRetryNotice {
  message: string;
  title: string;
  hint: string;
}

export interface BlockedRetryReporter {
  logLine: (text: string) => void;
  recordError: (input: TelemetryErrorInput) => void;
}

export function reportBlockedRetry(processes: readonly string[], reporter: BlockedRetryReporter): BlockedRetryNotice {
  const named = processes.length > 0 ? `: ${processes.join(', ')}` : '';
  reporter.logLine(`[boot] retry deferred because an existing process tree could not be stopped${named}\n`);
  reporter.recordError({
    component: 'electron',
    name: 'desktop.boot_retry_blocked',
    stage: 'boot',
    class: 'retry_blocked',
    message: `could not stop ${processes.length} process tree(s)`,
  });
  return {
    title: 'No se pudo reintentar el arranque',
    message: processes.length > 0
      ? `Siguen abiertos procesos del intento anterior que ${PRODUCT_NAME} no pudo cerrar${named}.`
      : 'Los procesos del intento anterior no se pudieron cerrar.',
    hint: 'Ciérralos en el Administrador de tareas (pestaña Detalles, Finalizar tarea) o reinicia el PC, y pulsa Reintentar.',
  };
}
