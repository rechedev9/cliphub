'use client';

import { useEffect, useRef, useState, type ReactNode } from 'react';
import { humanErrorText } from '@/lib/human-error';
import type { Song, Video } from '@/lib/api/types';
import { DEFAULT_EDIT_CONFIG } from '@/lib/api/reel-store';
import {
  GAME_VOLUME_DEFAULT_PERCENT,
  MUSIC_VOLUME_DEFAULT_PERCENT,
  gameVolumePercentToRequest,
  gameVolumeRequestToPercent,
  musicChoicesEqual,
  musicVolumePercentToRequest,
  musicVolumeRequestToPercent,
  type MusicChoice,
} from '@/lib/api/reel-music';
import { canRerenderWithMusic, reelCreativeBrief } from '@/lib/reel-brief';
import { usePresets, useRerenderVideoMusicMutation, useSongs } from '@/lib/studio-query/use-videos';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ds/dialog';
import { LibraryMusicDialogPanel } from '@/components/videos/library-music-dialog-panel';

export function LibraryMusicDialog({
  open,
  video,
  onOpenChange,
  onApplied,
  onCloseAutoFocus,
}: {
  open: boolean;
  video: Video;
  onOpenChange: (open: boolean) => void;
  onApplied: () => void;
  onCloseAutoFocus?: (event: Event) => void;
}): ReactNode {
  const original = currentMusicChoice(video);
  const [song, setSong] = useState<Song | null>(null);
  const [volumePercent, setVolumePercent] = useState(MUSIC_VOLUME_DEFAULT_PERCENT);
  const [gameVolumePercent, setGameVolumePercent] = useState(GAME_VOLUME_DEFAULT_PERCENT);
  const [playingId, setPlayingId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const wasOpen = useRef(false);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const playRequestRef = useRef(0);

  const songsQuery = useSongs({ enabled: open });
  const presetsQuery = usePresets({ enabled: open });
  const rerenderMutation = useRerenderVideoMusicMutation();

  const songs = songsQuery.data ?? null;
  const presets = presetsQuery.data ?? [];
  const preset =
    presets.find((item) => item.name === video.variant) ??
    presets.find((item) => item.default) ??
    presets[0] ??
    null;

  useEffect(() => {
    if (open && !wasOpen.current) {
      setSong(
        video.songId
          ? { id: video.songId, title: video.songId, artist: '', genre: '', previewUrl: '', durationSec: 0 }
          : null,
      );
      setVolumePercent(musicVolumeRequestToPercent(video.musicVolume));
      setGameVolumePercent(gameVolumeRequestToPercent(video.gameVolume));
      setError(null);
    }
    if (!open) {
      audioRef.current?.pause();
      setPlayingId(null);
    }
    wasOpen.current = open;
  }, [open, video.songId, video.musicVolume, video.gameVolume]);

  useEffect(() => {
    if (!open || !video.songId || songs === null) return;
    const matched = songs.find((item) => item.id === video.songId);
    if (matched) {
      setSong((current) => (current?.id === matched.id && current.previewUrl === matched.previewUrl ? current : matched));
    }
  }, [open, video.songId, songs]);

  async function togglePlay(candidate: Song): Promise<void> {
    const audio = audioRef.current;
    if (!audio) return;
    const request = ++playRequestRef.current;
    if (playingId === candidate.id) {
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
    audio.src = candidate.previewUrl;
    audio.currentTime = 0;
    try {
      await audio.play();
      if (request === playRequestRef.current) setPlayingId(candidate.id);
    } catch {
      if (request === playRequestRef.current) setPlayingId(null);
    }
  }

  const draft: MusicChoice = song
    ? {
        songId: song.id,
        musicVolume: musicVolumePercentToRequest(volumePercent),
        gameVolume: gameVolumePercentToRequest(gameVolumePercent),
      }
    : {};
  const musicChanged = !musicChoicesEqual(original, draft);
  const briefItems = reelCreativeBrief(
    video.editConfig ?? DEFAULT_EDIT_CONFIG,
    preset,
    song
      ? { status: 'track', title: song.title, volumePercent, gameVolumePercent }
      : { status: 'none' },
  );
  const busy = rerenderMutation.isPending;
  const ready = canRerenderWithMusic({ busy, musicChanged });

  async function apply(): Promise<void> {
    if (!ready) return;
    setError(null);
    try {
      await rerenderMutation.mutateAsync({ id: video.id, choice: draft });
      onOpenChange(false);
      onApplied();
    } catch (err) {
      setError(humanErrorText({ error: err, lead: 'No se pudo volver a montar el vídeo con la música.' }));
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="flex max-h-[90vh] max-w-lg flex-col overflow-hidden" onCloseAutoFocus={onCloseAutoFocus}>
        <DialogHeader className="shrink-0">
          <DialogTitle>{video.songId ? 'Cambiar música' : 'Añadir música'}</DialogTitle>
          <DialogDescription>
            La captura no se repite. El vídeo se vuelve a montar y sustituye al MP4 actual.
          </DialogDescription>
        </DialogHeader>

        <audio
          ref={audioRef}
          preload="none"
          onPause={() => setPlayingId(null)}
          onEnded={() => setPlayingId(null)}
          className="hidden"
        />

        <LibraryMusicDialogPanel
          videoId={video.id}
          currentSongId={video.songId}
          song={song}
          songs={songs}
          playingId={playingId}
          volumePercent={volumePercent}
          gameVolumePercent={gameVolumePercent}
          busy={busy}
          ready={ready}
          error={error}
          briefItems={briefItems}
          onTogglePlay={(candidate) => void togglePlay(candidate)}
          onSelectSong={setSong}
          onChangeVolume={setVolumePercent}
          onChangeGameVolume={setGameVolumePercent}
          onClearMusic={() => {
            setSong(null);
            setVolumePercent(MUSIC_VOLUME_DEFAULT_PERCENT);
            setGameVolumePercent(GAME_VOLUME_DEFAULT_PERCENT);
          }}
          onApply={() => void apply()}
        />
      </DialogContent>
    </Dialog>
  );
}

function currentMusicChoice(video: Video): MusicChoice {
  return video.songId
    ? { songId: video.songId, musicVolume: video.musicVolume, gameVolume: video.gameVolume }
    : {};
}
