import Link from 'next/link';
import { useRef, type ReactNode } from 'react';
import { FACEIT_PLAYERS_HREF } from '@/lib/clips/routes';
import { DEMO_FILE_ACCEPT } from '@/hooks/use-demo-intake';
import { Button } from '@/components/ds/button';

function Source({ picture, alt, text, action }: { picture: string; alt: string; text: string; action: ReactNode }): ReactNode {
  return (
    <li className="flex flex-col gap-2">
      <img src={picture} alt={alt} width={480} height={270} className="aspect-video w-full rounded-lg border border-(--sp-hairline-strong) object-contain" />
      <p className="text-xs text-(--sp-ink-2)">{text}</p>
      <div className="mt-auto">{action}</div>
    </li>
  );
}

export function DemoSourceHelp({
  extracting,
  onFiles,
  onSteam,
}: {
  extracting: boolean;
  onFiles: (files: FileList | null) => void;
  onSteam: () => void;
}): ReactNode {
  const input = useRef<HTMLInputElement>(null);
  return (
    <ul aria-label="Dónde consigo una demo" className="grid gap-3.5 sm:grid-cols-3">
      <Source
        picture="/help/source-steam.webp"
        alt="Panel de Steam con el campo «Código de partida»"
        text="Matchmaking y Premier: pega el código de la partida."
        action={<Button type="button" variant="secondary" size="sm" onClick={onSteam}>Traer de Steam</Button>}
      />
      <Source
        picture="/help/source-faceit.webp"
        alt="Pantalla «Jugadores FACEIT» con el buscador por nick"
        text="FACEIT: busca al jugador y abre la sala de su partida."
        action={<Button asChild variant="secondary" size="sm"><Link href={FACEIT_PLAYERS_HREF}>Buscar en FACEIT</Link></Button>}
      />
      <Source
        picture="/help/source-file.webp"
        alt="Botón «Elegir archivo» para .dem, .dem.zst, .zip o .rar"
        text="Un archivo que ya tienes en este PC."
        action={(
          <>
            <input
              ref={input}
              type="file"
              multiple
              accept={DEMO_FILE_ACCEPT}
              aria-label="Importar un archivo de demo"
              className="hidden"
              onClick={(event) => {
                event.currentTarget.value = '';
              }}
              onChange={(event) => onFiles(event.target.files)}
            />
            <Button type="button" variant="secondary" size="sm" disabled={extracting} onClick={() => input.current?.click()}>
              {extracting ? 'Extrayendo archivo…' : 'Importar archivo'}
            </Button>
          </>
        )}
      />
    </ul>
  );
}
