import type { ReactNode } from 'react';
import { StudioPageHeader } from '@/components/studio/page-header';
import { AppearanceSettings } from '@/components/settings/appearance-settings';
import { DesktopSettings } from '@/components/settings/settings-index';
import { currentEdition } from '@/lib/edition-routes';

function WebSettings(): ReactNode {
  return (
    <div className="flex flex-col gap-7">
      <StudioPageHeader title="Ajustes" description="Elige cómo se ve ClipMind. Tu cuenta y tu equipo están en Cuenta y Equipo." />
      <div className="measure-work flex flex-col gap-7">
        <AppearanceSettings />
      </div>
    </div>
  );
}

export default function SettingsPage(): ReactNode {
  if (currentEdition() === 'web') return <WebSettings />;
  return <DesktopSettings />;
}
