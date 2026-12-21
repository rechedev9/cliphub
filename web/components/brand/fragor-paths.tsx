import type { ReactElement } from 'react';

export const FRAGOR_VIEW_BOX = '4.5 0 100 100';

export function FragorPaths({ ink, accent }: { ink: string; accent: string }): ReactElement {
  return (
    <>
      <path className={ink} d="M22.4 8L70.4 8L65.6 32L43.6 32L41.6 42L55.6 42L51 65L37 65L31.6 92L5.6 92z" />
      <path className={accent} d="M77.4 8L96.4 8L91.6 32L72.6 32zM62.6 42L72.6 42L68 65L58 65z" />
    </>
  );
}
