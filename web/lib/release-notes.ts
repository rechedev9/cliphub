export interface ReleaseNoteItem {
  readonly title: string;
  readonly detail: string;
}

export interface ReleaseNoteEntry {
  readonly version: string;
  readonly items: readonly ReleaseNoteItem[];
}

export const RELEASE_NOTES: readonly ReleaseNoteEntry[] = [
  {
    version: '5.52.0',
    items: [
      {
        title: 'Tus demos de FACEIT, sin buscar carpetas',
        detail: 'Descarga la demo en FACEIT y pulsa Buscar en la sala: Studio la encuentra en Descargas. También puedes arrastrarla.',
      },
      {
        title: 'Los botones ya no se esconden',
        detail: 'En Cinemática, en los Shorts de un directo y al añadir música, el botón, el progreso y los errores quedan siempre a la vista.',
      },
      {
        title: 'Errores que se entienden',
        detail: 'Si falla una descarga, una demo o un vídeo, Studio te dice qué ha pasado y te deja reintentarlo cuando puede servir.',
      },
      {
        title: 'Textos de YouTube siempre editables',
        detail: 'Puedes escribir el título, la descripción y las etiquetas aunque no lleguen las sugerencias.',
      },
      {
        title: 'Aviso cuando queda poco disco',
        detail: 'Almacenamiento te avisa si falta espacio para grabar y te lleva a las capturas que puedes borrar.',
      },
    ],
  },
  {
    version: '5.51.2',
    items: [
      {
        title: 'Más vídeos de demo completa llegan al final',
        detail: 'Algunos fallaban al terminar porque el sonido no quedaba en el volumen correcto. Ahora Studio lo ajusta mejor.',
      },
      {
        title: 'Studio abre aunque la red vaya lenta',
        detail: 'Si tarda en encontrar una versión nueva de la herramienta de grabación, Studio abre igualmente y la instala para la próxima vez.',
      },
    ],
  },
  {
    version: '5.51.1',
    items: [
      {
        title: 'Las demos se analizan antes',
        detail: 'Studio lee cada demo alrededor de un 30 % más rápido.',
      },
      {
        title: 'Los archivos dañados ya no cierran el programa',
        detail: 'Si una demo o un paquete compartido está dañado, verás un aviso y podrás seguir trabajando.',
      },
    ],
  },
  {
    version: '5.51.0',
    items: [
      {
        title: 'Vuelve el listado de jugadores',
        detail: 'Elige quién sale en el vídeo con un clic en su fila, con sus estadísticas a la vista.',
      },
    ],
  },
  {
    version: '5.50.0',
    items: [
      {
        title: 'Elige las jugadas de tu Short',
        detail: 'El paso Jugadas vuelve a mostrar todas las jugadas, con las mejores ya marcadas. Quita, añade y cambia el orden en la misma pantalla.',
      },
      {
        title: 'Los 15 HUD a la vista',
        detail: 'En demo completa ves todos los diseños de HUD sin entrar en Personalizar.',
      },
    ],
  },
  {
    version: '5.49.0',
    items: [
      {
        title: 'Demos de hasta 2 GB',
        detail: 'Las partidas largas que superaban los 700 MB ya se pueden cargar. Si una demo pasa del máximo, el aviso te dice cuánto pesa.',
      },
    ],
  },
  {
    version: '5.48.0',
    items: [
      {
        title: 'Series BO3 y BO5 de una vez',
        detail: 'Elige al jugador una sola vez y crea un vídeo de cada mapa desde la misma pantalla. También puedes unirlos en uno.',
      },
      {
        title: 'Cinemática, un vídeo nuevo',
        detail: 'En Vídeos largos puedes hacer un vídeo que combina la vista del jugador con cámaras exteriores.',
      },
      {
        title: 'Shorts de stream en menos pasos',
        detail: 'Creas los Shorts desde la pantalla de la cámara, sin pasar por Revisar ni Guardar.',
      },
      {
        title: 'Ayuda con imágenes',
        detail: 'La guía y «¿Dónde consigo una demo?» ahora te lo enseñan con capturas en lugar de párrafos.',
      },
      {
        title: 'Seleccionar todo en Almacenamiento',
        detail: 'Marca de una vez todos los archivos de una sección y mira cuánto espacio ocupan antes de borrarlos.',
      },
      {
        title: 'Escríbenos desde Studio',
        detail: 'Con «Enviar comentarios», abajo en la barra lateral, puedes pedir una mejora o contar un fallo. Los registros solo se adjuntan si lo marcas.',
      },
      {
        title: 'Cancelar una grabación ya no cambia tu CS2',
        detail: 'Al cancelar o fallar una grabación, tus ajustes del juego vuelven a como estaban.',
      },
    ],
  },
];

function compareVersions(a: string, b: string): number {
  const left = a.split('.').map(Number);
  const right = b.split('.').map(Number);
  for (let i = 0; i < 3; i += 1) {
    const difference = (left[i] ?? 0) - (right[i] ?? 0);
    if (difference !== 0) return difference;
  }
  return 0;
}

export function unseenReleaseNotes(
  running: string,
  seen: string | null,
  entries: readonly ReleaseNoteEntry[] = RELEASE_NOTES,
): readonly ReleaseNoteEntry[] {
  return entries.filter(
    (entry) => compareVersions(entry.version, running) <= 0
      && (seen === null || compareVersions(entry.version, seen) > 0),
  );
}
