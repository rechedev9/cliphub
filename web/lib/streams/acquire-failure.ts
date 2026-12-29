import type { StreamJob } from '../api/streams.ts';

type AcquireFailureCopy = { message: string; retryHelps: boolean };

const BY_CODE: Readonly<Record<string, AcquireFailureCopy>> = {
  not_found: {
    message: 'No encontramos un vídeo en ese enlace. Puede que se haya borrado.',
    retryHelps: false,
  },
  auth_required: {
    message: 'El vídeo es privado o necesita iniciar sesión. No se puede descargar.',
    retryHelps: false,
  },
  unavailable: {
    message: 'El vídeo no está disponible ahora mismo. Puede ser privado, haber caducado o no verse en tu país.',
    retryHelps: true,
  },
  blocked: {
    message: 'La web del vídeo bloqueó la descarga. Espera un momento y vuelve a intentarlo.',
    retryHelps: true,
  },
  too_large: {
    message: 'El vídeo supera el tamaño máximo que Studio puede descargar.',
    retryHelps: false,
  },
  not_playable: {
    message: 'El vídeo se descargó, pero Studio no pudo abrirlo. Comprueba que queda espacio libre en el disco.',
    retryHelps: true,
  },
  error: {
    message: 'Comprueba tu conexión y que el vídeo sea público en Twitch, YouTube o Kick.',
    retryHelps: true,
  },
};

const UNKNOWN: AcquireFailureCopy = {
  message: 'No se pudo preparar el vídeo. Si sigue fallando, importa otro.',
  retryHelps: true,
};

export type StreamAcquireFailure = { message: string; canRetry: boolean; detail: string | null };

export function streamAcquireFailure(
  job: Pick<StreamJob, 'failure_code' | 'failure_reason' | 'source_url'>,
): StreamAcquireFailure {
  const known = BY_CODE[job.failure_code ?? ''];
  const copy = known ?? UNKNOWN;
  return {
    message: copy.message,
    canRetry: copy.retryHelps && Boolean(job.source_url?.trim()),
    detail: known === undefined ? job.failure_reason?.trim() || null : null,
  };
}
