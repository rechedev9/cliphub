'use client';

import type { ReactNode } from 'react';
import { Gift } from 'lucide-react';
import {
  AFFILIATE_FAMILY_CATALOG,
  KEYDROP_CODE_RE,
  affiliateDisplayLabel,
  affiliateFamilyLabel,
  isAffiliateStyle,
  stylesForFamily,
} from '@/lib/api/types';
import { selectAffiliateFamily, selectAffiliateOff, selectAffiliateStyle } from '@/lib/affiliate-banner';
import { Input } from '@/components/ui/input';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import { CHIP_SPACING, ChoiceDot, type EditOptionProps } from './option-parts';

export function AffiliateBannerOptions({ value, onChange, disabled }: EditOptionProps): ReactNode {
  const styles = stylesForFamily(value.keyDropFamily || 'KEYDROP');
  const code = (value.keyDropCode ?? '').trim();
  const codeValid = KEYDROP_CODE_RE.test(code);
  const familyLabel = affiliateFamilyLabel(value.keyDropFamily ?? '', value.keyDropStyle ?? '') || 'KeyDrop';
  return (
    <div className="@container/options flex min-w-0 flex-col gap-2">
      <span className="text-meta text-fg-3">Web de afiliados · elige una</span>
      <ToggleGroup
        type="single"
        value={value.keyDropFamily || ''}
        onValueChange={(next) => {
          if (next !== 'KEYDROP' && next !== 'CSGOSKINS') return;
          const selected = selectAffiliateFamily(
            { family: value.keyDropFamily ?? '', style: value.keyDropStyle ?? '' },
            next,
          );
          onChange({
            ...value,
            keyDropFamily: selected.family,
            keyDropStyle: selected.style,
            keyDropStartSeconds: value.keyDropStartSeconds ?? 0,
            keyDropEndSeconds: value.keyDropEndSeconds ?? 4,
          });
        }}
        disabled={disabled}
        variant="outline"
        spacing={CHIP_SPACING}
        className="flex-wrap"
        aria-label="Familia del banner"
      >
        {AFFILIATE_FAMILY_CATALOG.map((entry) => (
          <ToggleGroupItem key={entry.id} value={entry.id} aria-label={`Familia ${entry.label}`} className="group/choice">
            <ChoiceDot />
            {entry.label}
          </ToggleGroupItem>
        ))}
      </ToggleGroup>
      <span className="text-meta text-fg-3">Diseño de la placa · elige uno</span>
      <ToggleGroup
        type="single"
        value={value.keyDropStyle || 'off'}
        onValueChange={(next) => {
          if (!next) return;
          if (next === 'off') {
            const off = selectAffiliateOff();
            onChange({ ...value, keyDropFamily: off.family, keyDropStyle: off.style, keyDropCode: value.keyDropCode });
            return;
          }
          const selected = selectAffiliateStyle(value.keyDropFamily ?? '', next);
          if (!selected.style || !isAffiliateStyle(selected.family, selected.style)) return;
          onChange({
            ...value,
            keyDropFamily: selected.family,
            keyDropStyle: selected.style,
            keyDropStartSeconds: value.keyDropStartSeconds ?? 0,
            keyDropEndSeconds: value.keyDropEndSeconds ?? 4,
          });
        }}
        disabled={disabled}
        variant="outline"
        spacing={CHIP_SPACING}
        className="flex-wrap"
        aria-label="Estilo del banner"
      >
        <ToggleGroupItem value="off" aria-label="Sin banner" className="group/choice">
          <ChoiceDot />
          {value.keyDropFamily
            ? AFFILIATE_FAMILY_CATALOG.find((entry) => entry.id === value.keyDropFamily)?.offLabel ?? 'Sin banner'
            : 'Sin banner'}
        </ToggleGroupItem>
        {styles.map((entry) => (
          <ToggleGroupItem key={entry.id} value={entry.id} aria-label={`Estilo ${entry.label}`} title={entry.subtitle} className="group/choice">
            <ChoiceDot />
            <Gift className="size-4" />
            {entry.label}
          </ToggleGroupItem>
        ))}
      </ToggleGroup>
      <p className="text-body-sm text-fg-3">
        {styles.map((entry) => entry.label).join(', ')} son diseños de la placa de {familyLabel}. Sobre ella se lee tu propio código de afiliado.
      </p>
      {value.keyDropStyle ? (
        <div className="flex min-w-0 flex-col gap-3 pt-1">
          <div className="flex min-w-0 flex-col gap-1.5">
            <span className="text-meta text-fg-3">
              Tu código de afiliado
            </span>
            <Input
              value={value.keyDropCode ?? ''}
              placeholder="Ej. TUCODIGO"
              maxLength={16}
              disabled={disabled}
              className="font-mono uppercase"
              aria-invalid={!codeValid}
              onChange={(e) => onChange({ ...value, keyDropCode: e.target.value.toUpperCase() })}
              aria-label={`Código ${affiliateFamilyLabel(value.keyDropFamily ?? '', value.keyDropStyle)}`}
            />
            {codeValid ? (
              <p className="text-body-sm text-fg-3">
                En el vídeo se lee{' '}
                <span className="font-mono text-fg-1">
                  {affiliateDisplayLabel(value.keyDropFamily ?? '', value.keyDropStyle, code)}
                </span>
              </p>
            ) : (
              <p role="alert" className="text-body-sm text-destructive">
                {code === ''
                  ? `Escribe tu código de ${familyLabel}: sin él no se puede crear el vídeo con este banner.`
                  : 'Usa de 1 a 16 letras, números, guiones o guiones bajos, sin espacios.'}
              </p>
            )}
          </div>
          <div className="grid min-w-0 gap-3 @[20rem]/options:grid-cols-2">
            <div className="flex flex-col gap-1.5">
              <span className="text-meta text-fg-3">
                Entra (s)
              </span>
              <Input
                type="number"
                min={0}
                step={0.1}
                value={value.keyDropStartSeconds ?? 0}
                disabled={disabled}
                onChange={(e) =>
                  onChange({ ...value, keyDropStartSeconds: Number(e.target.value) })
                }
                aria-label="Segundo de entrada del banner"
              />
            </div>
            <div className="flex flex-col gap-1.5">
              <span className="text-meta text-fg-3">
                Sale (s)
              </span>
              <Input
                type="number"
                min={0.1}
                step={0.1}
                value={value.keyDropEndSeconds ?? 4}
                disabled={disabled}
                onChange={(e) =>
                  onChange({ ...value, keyDropEndSeconds: Number(e.target.value) })
                }
                aria-label="Segundo de salida del banner"
              />
            </div>
          </div>
          <p className="text-body-sm text-fg-3">
            La placa solo se ve entre esos segundos del vídeo (por defecto, de 0 a 4 s).
          </p>
        </div>
      ) : null}
    </div>
  );
}
