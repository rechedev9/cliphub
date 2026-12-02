export type StudioRestartBridge = {
  restart(): Promise<{ ok: boolean; error?: string }>;
};

export function getStudioRestart(scope: object = globalThis): StudioRestartBridge | null {
  const candidate = Reflect.get(scope, 'cliphubRestart');
  if (typeof candidate !== 'object' || candidate === null) return null;
  const restart = Reflect.get(candidate, 'restart');
  if (typeof restart !== 'function') return null;
  return {
    restart: () => Promise.resolve(restart.call(candidate)).then((value: unknown) => {
      if (typeof value === 'object' && value !== null && Reflect.get(value, 'ok') === true) return { ok: true };
      const error = typeof value === 'object' && value !== null ? Reflect.get(value, 'error') : undefined;
      return { ok: false, error: typeof error === 'string' ? error : undefined };
    }),
  };
}
