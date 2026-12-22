import type { ReactElement } from 'react';
import type { Metadata } from 'next';
import { Compass } from 'lucide-react';
import { NotFoundAction } from '@/components/shell/not-found-action';
import { currentEdition } from '@/lib/edition-routes';
import { BRAND_NAME } from '@/lib/product-name';

export const metadata: Metadata = { title: 'Página no encontrada' };

/**
 * 404 *inside* the shell. The root `not-found.tsx` renders under
 * `app/layout.tsx` only, so an unmatched route inside the app group used to
 * drop the sidebar and the command strip — a mistyped URL ejected you from the
 * product.
 */
export default function AppNotFound(): ReactElement {
  const web = currentEdition() === 'web';
  return (
    <div className="flex min-h-[60svh] items-center">
      <section className="studio-panel flex w-full max-w-[42rem] flex-col gap-5 p-7">
        <div className="flex items-start gap-4">
          <span className="grid size-11 shrink-0 place-items-center rounded-md border border-border-strong bg-surface-3 text-fg-2">
            <Compass className="size-5" aria-hidden />
          </span>
          <div className="min-w-0">
            <h1 className="font-display text-title font-bold text-fg-1">Esta página no existe</h1>
            <p className="mt-2 text-body text-fg-2">
              {web
                ? `Esa dirección no corresponde a ninguna pantalla de ${BRAND_NAME}. Puede que la partida o el recurso se hayan borrado, o que el enlace esté incompleto.`
                : `Esa dirección no corresponde a ninguna pantalla de ${BRAND_NAME}. Puede que el vídeo o la partida se hayan borrado, o que el enlace esté incompleto.`}
            </p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <NotFoundAction />
        </div>
      </section>
    </div>
  );
}
