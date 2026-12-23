import { studioFetchJson } from '../studio-query/api-error.ts';

export type FeedbackKind = 'bug' | 'idea' | 'other';

export type FeedbackDiagnostics = {
  readonly supportCode: string;
  readonly log: string;
};

export type FeedbackMessage = {
  readonly kind: FeedbackKind;
  readonly message: string;
  readonly contact: string;
  readonly diagnostics: FeedbackDiagnostics | null;
};

export const MAX_FEEDBACK_MESSAGE = 3000;
export const MAX_FEEDBACK_CONTACT = 200;

function textField(value: unknown, key: string): string {
  if (typeof value !== 'object' || value === null) return '';
  const field: unknown = Reflect.get(value, key);
  return typeof field === 'string' ? field : '';
}

export async function getFeedbackDiagnostics(): Promise<FeedbackDiagnostics> {
  const body = await studioFetchJson('/api/feedback/diagnostics', {
    error: { lead: 'No se pudieron leer los registros.' },
  });
  return { supportCode: textField(body, 'support_code'), log: textField(body, 'log') };
}

export async function sendFeedback(feedback: FeedbackMessage): Promise<string> {
  const body = await studioFetchJson('/api/feedback', {
    init: {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        kind: feedback.kind,
        message: feedback.message,
        contact: feedback.contact,
        include_diagnostics: feedback.diagnostics !== null,
        ...(feedback.diagnostics === null ? {} : { log: feedback.diagnostics.log }),
      }),
    },
    error: {
      lead: 'No se pudo enviar el mensaje.',
      codes: {
        rate_limited: 'Has enviado varios mensajes seguidos. Vuelve a intentarlo más tarde.',
        inbox_full: 'El buzón está lleno por hoy. Vuelve a intentarlo mañana.',
        community_unavailable: 'No se pudo conectar con el buzón. Comprueba tu conexión y vuelve a intentarlo. Tu mensaje sigue aquí.',
        community_disabled: 'El buzón está desactivado en esta configuración.',
      },
    },
  });
  const reference = textField(body, 'reference');
  if (reference === '') throw new Error('El buzón no confirmó el mensaje. Vuelve a intentarlo.');
  return reference;
}
