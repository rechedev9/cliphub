"use client";

import { useEffect, useRef, useState } from "react";
import {
  ArrowDown,
  Check,
  Clapperboard,
  FileVideo2,
  Fullscreen,
  Gamepad2,
  MonitorPlay,
  Pause,
  Play,
  RotateCcw,
  Share2,
  Smartphone,
} from "lucide-react";
import { type Locale } from "@/lib/site";
import { event } from "@/lib/events";
import { Results } from "./results";

const chapters = [
  {
    icon: Gamepad2,
    frame: 12,
    start: 0,
    es: "Juega",
    en: "Play",
    note: [
      "Juega una partida de CS2. Solo necesitas guardar la demo.",
      "Play a CS2 match. All you need to keep is the demo.",
    ],
  },
  {
    icon: FileVideo2,
    frame: 102,
    start: 68,
    es: "Abre la demo",
    en: "Import demo",
    note: [
      "Abre el archivo en Studio y revisa las jugadas que detecta.",
      "Open the file in Studio to review detected plays.",
    ],
  },
  {
    icon: Smartphone,
    frame: 151,
    start: 117,
    es: "Crea Shorts",
    en: "Make Shorts",
    note: [
      "Auto-Shorts graba tus jugadas en CS2 y crea un vídeo vertical por cada una.",
      "Auto-Shorts records your plays in CS2 and makes a vertical video for each one.",
    ],
  },
  {
    icon: MonitorPlay,
    frame: 206,
    start: 178,
    action: { href: "#demo-completa", es: "Comparar HUD", en: "Compare HUDs" },
    es: "Demo completa",
    en: "Full match",
    note: [
      "Elige un jugador y monta todas sus rondas con un HUD de retransmisión.",
      "Pick a player and turn their rounds into a full match with a broadcast HUD.",
    ],
  },
  {
    icon: Share2,
    frame: 317,
    start: 239,
    action: { href: "#descargar", es: "Descargar", en: "Get Studio" },
    es: "Publica",
    en: "Publish",
    note: [
      "Studio prepara el MP4 y los textos de YouTube. Tú subes los vídeos a tus redes.",
      "Studio prepares the MP4 and YouTube copy. You upload the videos to your channels.",
    ],
  },
];

export default function Story({ en }: Locale) {
  const film = useRef<HTMLVideoElement>(null);
  const [chapter, setChapter] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [ended, setEnded] = useState(false);
  const [fallback, setFallback] = useState(false);
  const [started, setStarted] = useState(false);
  const [at, setAt] = useState(0);
  const pending = useRef<number | null>(null);
  const step = chapters[chapter];
  const toggle = () => {
    const video = film.current;
    if (!video) return;
    if (!video.paused) {
      video.pause();
      return;
    }
    if (video.ended || ended) video.currentTime = 0;
    event("story_play");
    setStarted(true);
    void video.play().catch((error: Error) => {
      if (error.name !== "AbortError") setFallback(true);
    });
  };
  useEffect(() => {
    const v = film.current;
    if (!v) return;
    const stop = () => {
      if (document.hidden) v.pause();
    };
    const resetControls = () => {
      if (!document.fullscreenElement) v.controls = false;
    };
    document.addEventListener("fullscreenchange", resetControls);
    const obs = new IntersectionObserver(([entry]) => {
      if (!entry?.isIntersecting) v.pause();
    });
    obs.observe(v);
    document.addEventListener("visibilitychange", stop);
    return () => {
      obs.disconnect();
      document.removeEventListener("visibilitychange", stop);
      document.removeEventListener("fullscreenchange", resetControls);
    };
  }, []);
  const select = (i: number) => {
    const v = film.current;
    const time = (chapters[i].frame - 1) / 24;
    event("story_chapter", i);
    setChapter(i);
    setEnded(false);
    setAt(time);
    setStarted(true);
    if (!v || fallback) return;
    v.pause();
    pending.current = time;
    if (v.readyState === 0) v.load();
    else v.currentTime = time;
  };
  const watchLabel = en ? "Watch · 13 s" : "Ver demo · 13 s";
  const pauseLabel = en ? "Pause" : "Pausar";
  let playLabel = watchLabel;
  if (playing) playLabel = pauseLabel;
  else if (ended) playLabel = en ? "Replay" : "Ver de nuevo";
  else if (started) playLabel = en ? "Resume" : "Continuar";
  const nextStep = step.action ?? { href: "#playground", es: "Probar gratis", en: "Try for free" };
  const initialNote = en
    ? "Select a chapter or watch the whole process in 13 seconds."
    : "Elige un capítulo o mira el proceso completo en 13 segundos.";
  const PlayerIcon = ended ? RotateCcw : Play;
  const time = "0:" + String(Math.floor(at)).padStart(2, "0");
  return (
    <section id="como-funciona" className="story" aria-labelledby="headline">
      <div className={"stage" + (started ? " screening" : "")}>
        <div className="cinema">
          <video
            ref={film}
            playsInline
            muted
            onClick={(e) => {
              if (!e.currentTarget.controls) toggle();
            }}
            preload="none"
            poster="/film/desk.webp"
            aria-label={
              en
                ? "3D walkthrough of a player using Studio after a CS2 match"
                : "Animación 3D de un jugador que usa Studio tras una partida de CS2"
            }
            src="/film/story.mp4"
            onLoadedMetadata={(e) => {
              if (pending.current !== null) e.currentTarget.currentTime = pending.current;
            }}
            onSeeked={() => {
              pending.current = null;
            }}
            onPlay={() => {
              setPlaying(true);
              setEnded(false);
            }}
            onPause={() => setPlaying(false)}
            onError={() => setFallback(true)}
            onEnded={() => {
              setEnded(true);
              event("story_complete");
            }}
            onTimeUpdate={({ currentTarget: v }) => {
              if (pending.current !== null || !v.readyState) return;
              setAt(v.currentTime);
              setChapter(chapters.filter((s) => s.start <= v.currentTime * 24).length - 1);
            }}
          />
          {fallback && (
            <img
              className="still"
              src={chapter === 0 ? "/film/desk.webp" : "/film/step-" + chapter + ".webp"}
              alt={step.note[Number(en)]}
            />
          )}
          {!fallback && (
            <button
              className="big-screen"
              aria-label={en ? "Full screen" : "Pantalla completa"}
              onClick={() => {
                const v = film.current;
                if (!v) return;
                v.controls = true;
                if (v.requestFullscreen)
                  void v.requestFullscreen().catch(() => {
                    v.controls = false;
                    window.location.assign(v.src);
                  });
                else window.location.assign(v.src);
              }}
            >
              <Fullscreen />
            </button>
          )}
        </div>
        <Results en={en} onOpen={() => film.current?.pause()} />
        <div className="shell intro">
          <div className="eyebrow">
            <span className="dash" />
            Counter-Strike 2
          </div>
          <h1 id="headline">
            {en ? "From match" : "De la partida"}
            <br />
            <em>{en ? "to feed." : "a tus redes."}</em>
          </h1>
          <p>
            {en
              ? "Turn one CS2 demo into up to 10 Shorts and a full match for YouTube. Publish without waiting for an editor."
              : "Convierte una demo de CS2 en hasta 10 Shorts y un partido completo para YouTube. Publica sin esperar a un editor."}
          </p>
          <div className="actions">
            <a className="btn primary" href="#playground">
              <Clapperboard />
              {en ? "Make a Short" : "Crea tu Short"}
            </a>
            {!fallback && (
              <button className="btn outline" onClick={toggle}>
                {playing ? <Pause /> : <PlayerIcon fill="currentColor" />}
                {playLabel}
              </button>
            )}
          </div>
          <div className="assurance">
            <Check />
            {en ? "Windows 10 & 11" : "Windows 10 y 11"}
            <span /> {en ? "No account needed" : "Sin cuenta"}
            <span />
            {en ? "Local editing" : "Edición local"}
          </div>
        </div>
      </div>
      <div className="shell transport">
        <div className="rail">
          {!fallback && (
            <button className="play-round" aria-label={playLabel + " · 3D"} onClick={toggle}>
              {playing ? <Pause fill="currentColor" /> : <PlayerIcon fill="currentColor" />}
            </button>
          )}
          <div className="chapters">
            {chapters.map(({ icon: Icon, ...item }, i) => (
              <button key={item.start} aria-pressed={i === chapter} onClick={() => select(i)}>
                <span
                  className="progress"
                  style={{
                    width:
                      Math.min(1, Math.max(0, (at * 24 - item.start) / ((chapters[i + 1]?.start ?? 320) - item.start))) *
                        100 +
                      "%",
                  }}
                />
                <Icon />
                <span>{en ? item.en : item.es}</span>
              </button>
            ))}
          </div>
          <span className="clock">
            {time} <b>/</b> 0:13
          </span>
        </div>
        <div className="caption">
          <span className="micro">
            {en ? "3D walkthrough" : "Recorrido 3D"} <i> / </i> 0{chapter + 1}
          </span>
          <span aria-live={playing ? "off" : "polite"}>{started ? step.note[Number(en)] : initialNote}</span>
          <a href={nextStep.href}>
            {en ? nextStep.en : nextStep.es} <ArrowDown />
          </a>
        </div>
      </div>
    </section>
  );
}
