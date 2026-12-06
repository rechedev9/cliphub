'use client';

import { useEffect, useState, type ReactNode } from 'react';
import { Check, Copy } from 'lucide-react';
import {
  claudeCodeCommand,
  claudeDesktopConfigSnippet,
  getDesktopSettingsBridge,
  type StudioAssistantUpdate,
} from '@/lib/desktop-settings';
import { writeClipboardText } from '@/lib/clipboard-write';
import { useDesktopAssistantAccess, useUpdateDesktopAssistantAccessMutation } from '@/lib/studio-query/use-settings';
import { Badge } from '@/components/ds/badge';
import { Button } from '@/components/ds/button';
import { Surface } from '@/components/ds/surface';
import { Switch } from '@/components/ds/switch';
import { SettingsSection } from './settings-section';

export function AssistantSettings(): ReactNode {
  const bridge = getDesktopSettingsBridge();
  const accessQuery = useDesktopAssistantAccess();
  const updateMutation = useUpdateDesktopAssistantAccessMutation();
  const access = accessQuery.data;
  const unavailable = bridge?.getAssistantAccess === undefined || accessQuery.isError || access === null;

  const update = (change: Partial<StudioAssistantUpdate>): void => {
    if (!access) return;
    void updateMutation.mutateAsync({ enabled: access.enabled, ...change }).catch(() => {});
  };

  let body: ReactNode;
  if (accessQuery.isLoading && access === undefined) {
    body = (
      <div role="status" aria-label="Leyendo acceso de asistentes" className="space-y-3">
        <div className="h-14 w-full animate-pulse rounded-[var(--sp-radius-card)] bg-(--sp-surface-elevated)" />
        <div className="h-16 w-full animate-pulse rounded-[var(--sp-radius-card)] bg-(--sp-surface-elevated)" />
      </div>
    );
  } else if (unavailable || !access) {
    body = (
      <Surface level="z1" radius="card" className="px-4 py-3 text-[13px] text-(--sp-ink-2)">
        El acceso de asistentes solo está disponible en la app de escritorio, en su última versión.
      </Surface>
    );
  } else {
    body = (
      <div className="flex flex-col gap-3">
        <Surface level="z1" radius="card" className="flex items-center justify-between gap-4 px-4 py-3">
          <span id="assistant-switch-label" className="text-[13px] font-semibold text-(--sp-ink-1)">
            Permitir que un asistente use Studio
          </span>
          <Switch
            checked={access.enabled}
            disabled={updateMutation.isPending}
            aria-labelledby="assistant-switch-label"
            onCheckedChange={(enabled) => update({ enabled })}
          />
        </Surface>
        <AutoApprovalSwitch
          id="assistant-auto-starts"
          label="Aprobar automáticamente grabaciones y renders"
          help="Los asistentes podrán abrir CS2, grabar y renderizar sin preguntarte. No incluye ningún borrado."
          checked={access.autoApproveStarts}
          disabled={updateMutation.isPending || !access.enabled}
          onCheckedChange={(autoApproveStarts) => update({ autoApproveStarts })}
        />
        <AutoApprovalSwitch
          id="assistant-auto-deletes"
          label="Aprobar automáticamente borrar vídeos y capturas"
          help="Los asistentes podrán borrar vídeos terminados y capturas de CS2 sin preguntarte. Los demás borrados siempre piden confirmación."
          checked={access.autoApproveDeletes}
          disabled={updateMutation.isPending || !access.enabled}
          onCheckedChange={(autoApproveDeletes) => update({ autoApproveDeletes })}
        />
        {updateMutation.isError ? (
          <p role="alert" className="text-xs text-(--sp-danger)">
            No se pudo guardar el cambio. Inténtalo de nuevo.
          </p>
        ) : null}
        {access.enabled ? (
          <div className="flex flex-wrap gap-2 pt-1">
            <CopyButton
              label="Copiar configuración de Claude Desktop"
              text={claudeDesktopConfigSnippet(access.mcpPath)}
            />
            <CopyButton label="Copiar comando de Claude Code" text={claudeCodeCommand(access.mcpPath)} />
          </div>
        ) : null}
      </div>
    );
  }

  return (
    <SettingsSection
      id="assistants"
      title="Asistente IA (Claude, ChatGPT)"
      description="Un asistente conectado puede importar demos, crear Shorts y consultar tus partidas y vídeos. Antes de grabar o borrar te pide aprobación en el chat, salvo lo que apruebes automáticamente aquí. Solo funciona mientras Studio está abierto."
      status={
        access ? (
          <Badge tone={access.enabled ? 'success' : 'neutral'} dot>
            {access.enabled ? 'Activo' : 'Desactivado'}
          </Badge>
        ) : null
      }
    >
      {body}
    </SettingsSection>
  );
}

type AutoApprovalSwitchProps = {
  id: string;
  label: string;
  help: string;
  checked: boolean;
  disabled: boolean;
  onCheckedChange: (checked: boolean) => void;
};

function AutoApprovalSwitch({ id, label, help, checked, disabled, onCheckedChange }: AutoApprovalSwitchProps): ReactNode {
  return (
    <Surface level="z1" radius="card" className="flex items-center justify-between gap-4 px-4 py-3">
      <div className="min-w-0 space-y-0.5">
        <span id={`${id}-label`} className="block text-[13px] font-semibold text-(--sp-ink-1)">
          {label}
        </span>
        <p className="text-xs leading-relaxed text-(--sp-ink-2)">{help}</p>
      </div>
      <Switch
        checked={checked}
        disabled={disabled}
        aria-labelledby={`${id}-label`}
        onCheckedChange={onCheckedChange}
      />
    </Surface>
  );
}

function CopyButton({ label, text }: { label: string; text: string }): ReactNode {
  const [outcome, setOutcome] = useState<'idle' | 'copied' | 'failed'>('idle');

  useEffect(() => {
    if (outcome === 'idle') return;
    const timer = setTimeout(() => setOutcome('idle'), 2_000);
    return () => clearTimeout(timer);
  }, [outcome]);

  const copy = (): void => {
    void writeClipboardText(text)
      .then(() => setOutcome('copied'))
      .catch(() => setOutcome('failed'));
  };

  return (
    <div className="flex flex-col gap-1">
      <Button type="button" variant="secondary" size="sm" onClick={copy}>
        {outcome === 'copied' ? <Check aria-hidden className="size-3.5 text-(--sp-success)" /> : <Copy aria-hidden className="size-3.5" />}
        {outcome === 'copied' ? 'Copiado' : label}
      </Button>
      {outcome === 'failed' ? (
        <p role="alert" className="text-xs text-(--sp-danger)">
          No se pudo copiar al portapapeles.
        </p>
      ) : null}
    </div>
  );
}
