const QUEUE_HINT = 'Sigue el progreso en Mis vídeos.';
const QUEUE_BUSY = 'Empezará cuando quede libre CS2.';

const WARNING_DURATION_MS = 12_000;

export type FullDemoQueueToast = {
  description: string;
  duration?: number;
  closeButton?: boolean;
};

export function fullDemoQueueToast(recBusy: boolean, warnings: readonly { message: string }[] | null | undefined): FullDemoQueueToast {
  const hint = recBusy ? QUEUE_BUSY : QUEUE_HINT;
  const messages = (warnings ?? []).map((warning) => warning.message.trim()).filter((message) => message !== '');
  if (messages.length === 0) return { description: hint };
  return { description: `${messages.join(' ')} ${hint}`, duration: WARNING_DURATION_MS, closeButton: true };
}
