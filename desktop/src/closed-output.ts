import type { EventEmitter } from 'node:events';

export function ignoreClosedOutput(outputs: readonly EventEmitter[]): void {
  for (const output of outputs) output.on('error', () => undefined);
}
