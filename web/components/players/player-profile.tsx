'use client';

import Link from 'next/link';
import type { ReactNode } from 'react';
import { Copy, ExternalLink, MoreHorizontal, UploadCloud, UserMinus, UserPlus } from 'lucide-react';
import { DropdownMenu as DropdownMenuPrimitive } from 'radix-ui';
import { toast } from 'sonner';
import type { FaceitFollowedPlayer } from '@/lib/api/faceit';
import { SHORTS_HREF } from '@/lib/clips/routes';
import { Badge } from '@/components/ds/badge';
import { Button, DS_FOCUS_RING } from '@/components/ds/button';
import { cn } from '@/lib/utils';
import { CountryFlag } from './country-flag';
import { LevelBadge } from './level-badge';
import { PlayerAvatar } from './player-avatar';

export function PlayerProfile({ player, onUnfollow, unfollowing, onFollow, followError, place }: {
  player: FaceitFollowedPlayer;
  onUnfollow?: () => void;
  unfollowing: boolean;
  onFollow?: () => void;
  followError?: string;
  place?: string;
}): ReactNode {
  async function copySteamID(): Promise<void> {
    if (!player.steam_id64) return;
    try {
      await navigator.clipboard.writeText(player.steam_id64);
      toast.success('Steam ID copiado');
    } catch {
      toast.error('No se pudo copiar el Steam ID. Selecciona el número para copiarlo.');
    }
  }

  return (
    <header className="flex flex-wrap items-center gap-5 border-b border-(--sp-hairline) p-4 sm:p-5">
      <div className="relative shrink-0">
        <PlayerAvatar nickname={player.nickname} playerID={player.id} avatar={player.avatar} size={84} />
        <LevelBadge
          level={player.skill_level}
          className="absolute -right-1.5 -bottom-1.5 size-8 text-xs ring-2 ring-(--sp-surface-card)"
        />
      </div>
      <div className="min-w-0 flex-1 basis-44">
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="break-words text-[18px] font-semibold tracking-tight text-(--sp-ink-1)">
            {player.nickname}
          </h2>
          {player.country ? (
            <Badge tone="neutral" size="sm">
              <CountryFlag code={player.country} decorative />
              <span className="uppercase">{player.country}</span>
            </Badge>
          ) : null}
        </div>
        <p className="mt-1 text-[13px] text-(--sp-ink-2)">
          FACEIT · Nivel {player.skill_level ?? '-'}
          {place ? ` · ${place}` : ''}
        </p>
        <p className="mt-1.5 font-mono text-[20px] font-semibold text-(--sp-ink-1) tabular-nums">
          {player.elo ?? '-'} <span className="font-sans text-xs font-medium text-(--sp-ink-3)">ELO</span>
        </p>
        <div className="mt-1 flex min-w-0 items-center gap-1 text-xs text-(--sp-ink-3)">
          <span className="flex min-w-0 items-center gap-1.5">
            <span className="shrink-0 whitespace-nowrap">Steam ID</span>
            <span className="truncate font-mono text-(--sp-ink-2) tabular-nums select-all" title={player.steam_id64}>
              {player.steam_id64 ?? '-'}
            </span>
          </span>
          {player.steam_id64 ? (
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              aria-label="Copiar Steam ID"
              onClick={() => void copySteamID()}
            >
              <Copy aria-hidden className="size-3.5" />
            </Button>
          ) : null}
        </div>
      </div>

      <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto">
        <Button asChild variant="secondary" size="sm" className="flex-1 sm:flex-none">
          <a href={player.profile_url} target="_blank" rel="noreferrer">
            Ver perfil FACEIT
            <ExternalLink aria-hidden className="size-3.5" />
          </a>
        </Button>
        <Button asChild variant="primary" size="sm" className="flex-1 sm:flex-none">
          <Link
            href={SHORTS_HREF}
            title="Sube el archivo .dem de una partida de la tabla: descárgalo antes desde su sala de FACEIT."
          >
            <UploadCloud aria-hidden className="size-4" />
            Subir demo descargada
          </Link>
        </Button>
        {onFollow || onUnfollow ? (
          <DropdownMenuPrimitive.Root>
            <DropdownMenuPrimitive.Trigger asChild>
              <Button
                type="button"
                variant="secondary"
                size="icon-sm"
                aria-label={`Opciones de ${player.nickname}`}
                disabled={unfollowing}
              >
                <MoreHorizontal aria-hidden className="size-4" />
              </Button>
            </DropdownMenuPrimitive.Trigger>
            <DropdownMenuPrimitive.Portal>
              <DropdownMenuPrimitive.Content
                align="end"
                sideOffset={6}
                className="z-50 min-w-48 rounded-[var(--sp-radius-control)] border border-(--sp-hairline-strong) bg-(--sp-surface-elevated) p-1 text-(--sp-ink-1) shadow-(--sp-rim-light) outline-none"
              >
                {onFollow ? (
                  <DropdownMenuPrimitive.Item
                    onSelect={onFollow}
                    className={cn(
                      'flex cursor-pointer items-center gap-2 rounded-[4px] px-2.5 py-1.5 text-[13px] text-(--sp-ink-1) outline-none hover:bg-white/10 focus:bg-white/10',
                      DS_FOCUS_RING,
                    )}
                  >
                    <UserPlus aria-hidden className="size-4 text-(--sp-ink-2)" />
                    Añadir {player.nickname} a Seguidos
                  </DropdownMenuPrimitive.Item>
                ) : null}
                {onUnfollow ? (
                  <DropdownMenuPrimitive.Item
                    onSelect={onUnfollow}
                    className={cn(
                      'flex cursor-pointer items-center gap-2 rounded-[4px] px-2.5 py-1.5 text-[13px] text-(--sp-danger) outline-none hover:bg-(--sp-danger)/12 focus:bg-(--sp-danger)/12',
                      DS_FOCUS_RING,
                    )}
                  >
                    <UserMinus aria-hidden className="size-4" />
                    Dejar de seguir a {player.nickname}
                  </DropdownMenuPrimitive.Item>
                ) : null}
              </DropdownMenuPrimitive.Content>
            </DropdownMenuPrimitive.Portal>
          </DropdownMenuPrimitive.Root>
        ) : null}
      </div>

      {followError ? (
        <p role="alert" className="basis-full text-xs text-(--sp-danger) sm:text-right">
          {followError}
        </p>
      ) : null}
    </header>
  );
}
