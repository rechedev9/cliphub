'use client';

import { useEffect, useState, type ReactElement } from 'react';
import { PRODUCT_NAME } from '@/lib/product-name';
import { getDesktopSettingsBridge } from '@/lib/desktop-settings';
import { languages, parseLanguage, studioLanguage, studioText, type Language } from '@/lib/studio-language';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import { SettingsSection } from './settings-section';

const restart = {
  es: 'Cierra y vuelve a abrir Studio para aplicar el idioma.',
  en: 'Close and reopen Studio to apply the language.',
  ru: 'Закройте и снова откройте Studio, чтобы сменить язык.',
  pt: 'Feche e abra o Studio novamente para aplicar o idioma.',
};

export function LanguageSettings(): ReactElement {
  const active = studioLanguage();
  const [selected, setSelected] = useState<Language>(active);
  const [ready, setReady] = useState(false);
  const [unavailable, setUnavailable] = useState(false);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    const bridge = getDesktopSettingsBridge();
    if (!bridge?.setLanguage) {
      setUnavailable(true);
      return;
    }
    let live = true;
    void bridge.getAppInfo().then((info) => {
      if (live) setSelected(parseLanguage(info.language));
    }).catch(() => { if (live) setFailed(true); }).finally(() => { if (live) setReady(true); });
    return () => { live = false; };
  }, []);

  async function change(value: string): Promise<void> {
    if (!ready || !value) return;
    setReady(false);
    setFailed(false);
    try {
      if (await getDesktopSettingsBridge()?.setLanguage?.(value) === true) setSelected(parseLanguage(value));
      else setFailed(true);
    } catch {
      setFailed(true);
    } finally {
      setReady(true);
    }
  }

  const needsRestart = selected !== active;
  let statusText: string | null = null;
  if (failed) {
    statusText = studioText('No se pudo guardar el idioma.', 'Could not save the language.', 'Не удалось сохранить язык.', 'Não foi possível salvar o idioma.');
  } else if (unavailable) {
    statusText = studioText('El cambio de idioma está disponible desde la app de escritorio.', 'Language switching is available from the desktop app.', 'Смена языка доступна в настольном приложении.', 'A troca de idioma está disponível no app para desktop.');
  } else if (needsRestart) {
    statusText = restart[selected];
  }

  return (
    <SettingsSection id="language" title={studioText('Idioma', 'Language', 'Язык', 'Idioma')}
      description={studioText('Idioma de {0} en este PC.', '{0} language on this PC.', 'Язык {0} на этом компьютере.', 'Idioma do {0} neste PC.', PRODUCT_NAME)}>
      <ToggleGroup type="single" variant="filter" spacing={2} aria-labelledby="language-title" className="flex-wrap"
        value={selected} disabled={!ready} onValueChange={(value) => void change(value)}>
        {Object.entries(languages).map(([code, name]) => (
          <ToggleGroupItem key={code} value={code} lang={code}>{name}</ToggleGroupItem>
        ))}
      </ToggleGroup>
      {statusText ? (
        <p role="status" lang={failed || unavailable ? active : selected} className="text-body-sm text-fg-2">
          {statusText}
        </p>
      ) : null}
    </SettingsSection>
  );
}
