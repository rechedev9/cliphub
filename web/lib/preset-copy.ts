// Spanish picker copy; registry descriptions stay English. Unknown names fall back to the API string.

export const NATIVE_HUD_LABEL = 'Nativo CS2 (radar, vida, killfeed)';

/** Spanish registry descriptions keyed by preset name. Keep in sync with preset.go. */
export const PRESET_DESCRIPTION_ES: Record<string, string> = {
  'viral-60-clean':
    'Edición viral limpia por defecto: POV a 60fps sin HUD que conserva el kill feed del juego, con un zoom rápido en cada baja.',
  parallax: 'El foco pasa del primer plano a la jugada. Títulos con volumen y cortes al ritmo de la música.',
  'parallax-soft': 'Desenfoque suave para mantener más detalle del escenario.',
  'parallax-max': 'Cambios de foco más marcados y mayor separación entre planos.',
  'redline-cinema':
    'Montaje de cine con el nombre del jugador sobre la acción, color de película y sonido continuo entre planos.',
  redline:
    'Estilo de cómic en tinta roja con cortes al ritmo de la pista y cámara lenta sin zoom en las bajas.',
  'phonk-edit':
    'El color entra con la primera baja. El montaje ajusta las pausas al ritmo de la pista que elijas.',
  'clean-pov-60':
    'POV en primera persona totalmente sin HUD: zoom cinematográfico en cada baja, sin HUD ni kill feed del juego.',
  'full-hud-60':
    'POV con el HUD completo del juego: mantiene visibles el HUD de CS2, la vida, la munición y el radar sobre la edición viral.',
  'viral-aggressive-60':
    'Edición TikTok agresiva: POV a 60fps sin HUD que conserva el kill feed, con colores muy saturados y destellos de color en los headshots.',
  'gameplay-pov-60':
    'POV de YouTube con el HUD nativo de CS2 (radar, vida, munición y killfeed); 1920×1080 a 60fps, con los colores del juego sin retocar.',
};

/** Localized description, or the API English string for unknown presets. */
export function presetDescription(preset: { name: string; description: string }): string {
  return PRESET_DESCRIPTION_ES[preset.name] ?? preset.description;
}
