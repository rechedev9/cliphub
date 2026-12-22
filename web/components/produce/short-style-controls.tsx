import type { ReactNode } from 'react';

const hints = [
  ['phonk-edit', 'Elige una pista para sincronizar las bajas y activa 120 FPS para una cámara lenta más fluida.'],
  ['redline-cinema', 'Cortes de cine y sonido continuo. Con 120 FPS la cámara lenta gana fluidez.'],
  ['redline', 'Tinta roja y cortes al ritmo de la música. Mantén Velocidad y Corte para una mira estable.'],
] as const;

const levels = [
  ['parallax-soft', 'Suave', 'Conserva más detalle del escenario.'],
  ['parallax', 'Equilibrado', 'Separa el primer plano y lleva el foco a la jugada.'],
  ['parallax-max', 'Intenso', 'Acentúa el desenfoque y los cambios de foco.'],
] as const;

export function ShortStyleControls({ variant, disabled, onSelect }: {
  variant: string | null;
  disabled: boolean;
  onSelect: (name: string) => void;
}): ReactNode {
  const active = levels.find(([key]) => key === variant);
  if (!active) {
    const hint = hints.find(([key]) => key === variant);
    return hint ? <p className="text-xs text-(--sp-ink-2)">{hint[1]}</p> : null;
  }
  return (
    <fieldset disabled={disabled} className="flex flex-col gap-2">
      <legend className="mb-2 text-xs font-semibold text-(--sp-ink-1)">Profundidad</legend>
      <div className="flex flex-wrap gap-1">
        {levels.map(([key, title]) => (
          <button
            type="button"
            key={key}
            aria-pressed={variant === key}
            onClick={() => onSelect(key)}
            className="flex-1 rounded-lg border border-(--sp-hairline) px-2 py-2 text-xs font-semibold text-(--sp-ink-2) hover:bg-(--sp-surface-card) aria-pressed:border-(--sp-brand-pulse) aria-pressed:text-(--sp-ink-1) disabled:opacity-50"
          >
            {title}
          </button>
        ))}
      </div>
      <p className="text-xs text-(--sp-ink-2)">{active[2]} Activa 120 FPS en «Efectos y transiciones» si quieres una cámara lenta más fluida.</p>
      <p className="text-xs text-(--sp-ink-2)">La IA se ejecuta en tu PC. La primera vez descarga unos 200 MB. El render tarda más.</p>
    </fieldset>
  );
}
