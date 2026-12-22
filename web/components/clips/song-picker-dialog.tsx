'use client';

import { SongWaveform } from './song-waveform';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Check, Pause, Play, Star } from 'lucide-react';
import type { Song } from '@/lib/api/types';
import { api } from '@/lib/api';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { cn } from '@/lib/utils';
import { PRODUCT_NAME } from '@/lib/product-name';

export type SongPickerDialogProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Called with the chosen song; the page stores it and closes the dialog. */
  onChoose: (songId: string, songTitle: string) => void;
  /** Currently selected song id (its row is marked as chosen). */
  selectedSongId?: string | null;
  duration?: number;
};

export type SongCatalogProps = {
  /** When false, playback stops and the catalog does not fetch. */
  active: boolean;
  selectedSongId?: string | null;
  duration?: number;
  onChoose: (song: Song) => void;
};

function mmss(totalSec: number): string {
  if (!totalSec || totalSec < 0) return '';
  const m = Math.floor(totalSec / 60);
  const s = Math.floor(totalSec % 60);
  return `${m}:${String(s).padStart(2, '0')}`;
}

/**
 * The curated soundtrack list plus one shared preview player. Used by the
 * pre-capture picker and by the Library music rerender dialog.
 */
export function SongCatalog({ active, selectedSongId, onChoose, duration }: SongCatalogProps): ReactNode {
  const [songs, setSongs] = useState<Song[] | null>(null);
  const [playingId, setPlayingId] = useState<string | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const playRequestRef = useRef(0);
  const [query, setQuery] = useState('');
  const [genre, setGenre] = useState('');
  const [onlyStars, setOnlyStars] = useState(false);
  const [favorites, setFavorites] = useState<string[]>([]);
  const [previewId, setPreviewId] = useState<string | null>(null);
  const [error, setError] = useState('');
  const favoriteKey = 'studio.music.favorites';
  useEffect(() => {
    try {
      const volume = localStorage.getItem('studio.music.previewVolume');
      if (audioRef.current && volume !== null && Number(volume) >= 0 && Number(volume) <= 1) audioRef.current.volume = Number(volume);
      const ids: unknown = JSON.parse(localStorage.getItem(favoriteKey) ?? '[]');
      if (Array.isArray(ids)) setFavorites(ids.filter((id) => typeof id === 'string'));
    } catch {
      setFavorites([]);
    }
  }, []);
  const star = (id: string) => {
    const next = favorites.includes(id) ? favorites.filter((key) => key !== id) : [...favorites, id];
    setFavorites(next);
    try {
      localStorage.setItem(favoriteKey, JSON.stringify(next));
    } catch {
      setError('Los favoritos solo se conservarán mientras este panel esté abierto.');
    }
  };
  const preview = songs?.find((song) => song.id === previewId);
  const genres = [...new Set(songs?.map((song) => song.genre).filter(Boolean))].sort();
  const shown = songs?.filter((song) => (!genre || song.genre === genre)
    && (!onlyStars || favorites.includes(song.id))
    && [song.title, song.genre, song.artist].join(' ').toLowerCase().includes(query.trim().toLowerCase())) ?? [];

  useEffect(() => {
    if (!active) return;
    let mounted = true;
    (async () => {
      const next = await api.listSongs().catch(() => []);
      if (mounted) setSongs(next);
    })();
    return () => {
      mounted = false;
    };
  }, [active]);

  useEffect(() => {
    if (active) return;
    playRequestRef.current++;
    audioRef.current?.pause();
    setPlayingId(null);
  }, [active]);

  async function togglePlay(song: Song): Promise<void> {
    const audio = audioRef.current;
    if (!audio) return;
    const request = ++playRequestRef.current;
    if (playingId === song.id) {
      audio.pause();
      setPlayingId(null);
      return;
    }
    if (!audio.paused) {
      await new Promise<void>((resolve) => {
        audio.addEventListener('pause', () => resolve(), { once: true });
        audio.pause();
      });
      if (request !== playRequestRef.current) return;
    }
    setError('');
    if (previewId !== song.id) {
      setPreviewId(song.id);
      audio.src = song.previewUrl;
      audio.currentTime = 0;
    }
    try {
      await audio.play();
      if (request === playRequestRef.current) setPlayingId(song.id);
    } catch {
      if (request === playRequestRef.current) {
        setPlayingId(null);
        setError('No se pudo reproducir este tema. Prueba otro o vuelve a intentarlo.');
      }
    }
  }

  let list: ReactNode;
  if (songs === null) {
    list = <SongRowSkeletons />;
  } else if (songs.length === 0) {
    list = (
      <p className="px-2 py-8 text-center text-body-sm text-fg-2">
        No se encontró el catálogo de música. Reinicia {PRODUCT_NAME} o continúa sin música.
      </p>
    );
  } else {
    list = (
      <ul className="flex flex-col gap-1.5">
        {shown.length === 0 && <li className="p-3 text-sm text-fg-2">Sin temas con estos filtros.</li>}
        {shown.map((song) => (
          <SongRow
            key={song.id}
            song={song}
            favorite={favorites.includes(song.id)}
            onStar={() => star(song.id)}
            repeats={song.durationSec > 0 && (duration ?? 0) > song.durationSec}
            playing={playingId === song.id}
            selected={selectedSongId === song.id}
            onTogglePlay={() => void togglePlay(song)}
            onUse={() => onChoose(song)}
          />
        ))}
      </ul>
    );
  }

  return (
    <>
      <div className="flex flex-wrap items-center gap-2 text-[13px]">
        <input type="search" aria-label="Buscar música" placeholder="Buscar tema o artista" value={query} onChange={(event) => setQuery(event.target.value)}
          className="h-8 min-w-32 flex-1 rounded-md border border-border bg-background px-2" />
        <select aria-label="Género musical" value={genre} onChange={(event) => setGenre(event.target.value)}
          className="h-8 rounded-md border border-border bg-background px-2">
          <option value="">Todos los géneros</option>
          {genres.map((value) => <option key={value} value={value}>{value}</option>)}
        </select>
        <Button type="button" size="sm" variant={onlyStars ? 'default' : 'outline'} aria-pressed={onlyStars} onClick={() => setOnlyStars(!onlyStars)}>Favoritos</Button>
      </div>
      {error && <p role="status" className="text-sm text-fg-2">{error}</p>}
      {previewId && <p className="text-[13px] text-fg-2">Vista previa · {preview?.title}</p>}
      {active && preview?.previewUrl && <SongWaveform key={preview.id} url={preview.previewUrl} />}
      <audio
        controls
        aria-label="Escucha y volumen de la vista previa"
        onVolumeChange={(event) => {
          try {
            localStorage.setItem('studio.music.previewVolume', String(event.currentTarget.volume));
          } catch {}
        }}
        onPlay={() => setPlayingId(previewId)}
        ref={audioRef}
        preload="none"
        onPause={() => setPlayingId(null)}
        onEnded={() => setPlayingId(null)}
        className={previewId ? 'h-9 w-full' : 'hidden'}
      />
      <div className="-mx-2 max-h-[min(42dvh,22rem)] overflow-y-auto px-2">{list}</div>
    </>
  );
}

/**
 * SongPickerDialog — the soundtrack picker. Lists the orchestrator's curated
 * open-source catalog, plays a real audio preview per row (one shared <audio>),
 * and commits the chosen track to the reel. Music is optional; the reel is
 * created from the page's main CTA.
 */
export function SongPickerDialog({ open, onOpenChange, onChoose, selectedSongId, duration }: SongPickerDialogProps) {
  const opener = useRef<{ control: HTMLElement; section: HTMLElement | null } | null>(null);
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        className="max-h-[90dvh] overflow-y-auto sm:max-w-2xl"
        onOpenAutoFocus={() => {
          const control = document.activeElement;
          opener.current = control instanceof HTMLElement ? { control, section: control.closest('section') } : null;
        }}
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          const from = opener.current;
          (from?.control.isConnected ? from.control : from?.section?.querySelector('button'))?.focus();
        }}
      >
        <DialogHeader>
          <DialogTitle className="font-[family-name:var(--font-display)] tracking-tight">Elige un tema</DialogTitle>
          <DialogDescription>
            Escucha un tema antes de elegirlo. El volumen de la vista previa no cambia la mezcla del vídeo.
          </DialogDescription>
        </DialogHeader>
        <SongCatalog
          duration={duration}
          active={open}
          selectedSongId={selectedSongId}
          onChoose={(song) => onChoose(song.id, song.title)}
        />
      </DialogContent>
    </Dialog>
  );
}

type SongRowProps = {
  song: Song;
  favorite: boolean;
  onStar: () => void;
  repeats: boolean;
  playing: boolean;
  selected: boolean;
  onTogglePlay: () => void;
  onUse: () => void;
};

function SongRow({ song, playing, selected, onTogglePlay, onUse, onStar, favorite, repeats }: SongRowProps) {
  const meta = [song.genre, mmss(song.durationSec), repeats && 'En bucle'].filter(Boolean).join(' · ');
  return (
    <li
      className={cn(
        'flex items-center gap-3 rounded-lg border bg-card px-3 py-2.5',
        selected ? 'border-primary/60 ring-1 ring-primary/40' : 'border-border',
      )}
    >
      <Button
        type="button"
        variant="ghost"
        size="icon-sm"
        onClick={onTogglePlay}
        aria-label={playing ? `Pausar ${song.title}` : `Escuchar ${song.title}`}
        className="shrink-0 text-fg-3 hover:text-fg-1"
      >
        {playing ? <Pause /> : <Play />}
      </Button>

      <div className="min-w-0 flex-1">
        <p className="truncate text-body-sm font-semibold text-fg-1">{song.title}</p>
        {/* Only the artist truncates, so genre and length always stay readable. */}
        <p className="flex min-w-0 text-meta text-fg-3">
          <span className="min-w-[4ch] truncate">{song.artist}</span>
          {meta ? <span className="shrink-0 whitespace-nowrap">&nbsp;· {meta}</span> : null}
        </p>
      </div>

      {playing ? <Equalizer /> : null}
      <Button type="button" variant="ghost" size="icon-sm" aria-label={'Favorito · ' + song.title} aria-pressed={favorite} onClick={onStar}>
        <Star aria-hidden className={favorite ? 'fill-current' : 'text-fg-3'} />
      </Button>

      <Button type="button" size="sm" variant={selected ? 'default' : 'outline'} onClick={onUse} className="shrink-0">
        {selected ? <Check /> : null}
        {selected ? 'Elegido' : 'Elegir'}
      </Button>
    </li>
  );
}

/**
 * A decorative equalizer that animates while a preview plays. Keyframes are
 * scoped here (globals.css is foundation-owned) and honor prefers-reduced-motion.
 */
function Equalizer() {
  return (
    <span aria-hidden className="flex h-4 items-end gap-0.5">
      <style>{EQ_KEYFRAMES}</style>
      {[0, 1, 2, 3].map((i) => (
        <span
          key={i}
          className="ff-equalizer-bar w-0.5 rounded-full bg-primary"
          style={{ height: `${36 + (i % 3) * 18}%`, animationDelay: `${i * 0.12}s` }}
        />
      ))}
    </span>
  );
}

const EQ_KEYFRAMES = `
@keyframes ff-eq {
  0%, 100% { height: 30%; }
  50% { height: 100%; }
}
@media (prefers-reduced-motion: reduce) {
  @keyframes ff-eq { 0%, 100% { height: 55%; } }
}
`;

function SongRowSkeletons() {
  return (
    <ul role="status" aria-label="Cargando canciones" className="flex flex-col gap-1.5">
      {[0, 1, 2, 3].map((i) => (
        <li key={i} className="flex items-center gap-3 rounded-lg border border-border bg-card px-3 py-2.5">
          <Skeleton className="size-8 shrink-0 shadow-none" />
          <div className="flex-1 space-y-1.5">
            <Skeleton className="h-3.5 w-24 shadow-none" />
            <Skeleton className="h-3 w-16 shadow-none" />
          </div>
          <Skeleton className="h-8 w-28 shadow-none" />
        </li>
      ))}
    </ul>
  );
}
