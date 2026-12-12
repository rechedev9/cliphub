"use client";

import { useEffect, useRef, useState } from "react";
import { ArrowRight, Check, ChevronRight, Film, Layers, Maximize, Play, RotateCcw, Scan, Video } from "lucide-react";
import { type Locale } from "@/lib/site";
import { limits, levels, pick, plays } from "@/lib/samples";
import { event } from "@/lib/events";

function useSinglePlayer() {
  const ref = useRef<HTMLVideoElement>(null);
  useEffect(() => {
    const video = ref.current;
    if (!video) return;
    const obs = new IntersectionObserver(([entry]) => {
      if (!entry?.isIntersecting) video.pause();
    });
    obs.observe(video);
    return () => obs.disconnect();
  }, []);
  return ref;
}

export function Shorts({ en }: Locale) {
  const [level, setLevel] = useState(0.6);
  const [limit, setLimit] = useState(5);
  const [index, setIndex] = useState(0);
  const [apart, setApart] = useState(false);
  const [on, setOn] = useState([true, true, true, true]);
  const [motion, setMotion] = useState(false);
  const selected = pick(level, limit);
  const play = selected[index] ?? selected[0];
  const options = en ? ["Best only", "Highlights", "More plays"] : ["Solo las mejores", "Destacadas", "Más jugadas"];
  const layers = en ? ["Score", "Play badge", "Captions", "Logo"] : ["Marcador", "Jugada", "Subtítulos", "Logo"];
  const layerAction = en ? ["Split layers", "Assemble"] : ["Separar capas", "Unir capas"];
  const videoAction = en ? ["Play sample", "Stop preview"] : ["Reproducir muestra", "Detener muestra"];
  const filter = (v: number, n: number) => {
    film.current?.pause();
    setIndex(0);
    setLevel(v);
    setLimit(n);
    setMotion(false);
    event("demo_selection", pick(v, n).length);
  };
  const film = useSinglePlayer();
  const playVideo = () => {
    if (!film.current) return;
    if (!film.current.paused) {
      film.current.pause();
      setMotion(false);
      return;
    }
    setApart(false);
    event("preview");
    film.current.currentTime = 0;
    void film.current.play().catch(() => {
      if (film.current) film.current.controls = true;
    });
  };
  return (
    <section id="shorts" className="block sample">
      <div className="shell split">
        <div>
          <div className="eyebrow">
            <span className="dash" />
            Auto-Shorts
          </div>
          <h2>
            {en ? "One demo." : "Una demo."}
            <br />
            {en ? "Up to " : "Hasta "}
            <em>10 Shorts.</em>
          </h2>
          <p>
            {en
              ? "Pick the threshold and batch size. Studio takes the best qualifying play per round, records them in one CS2 session and makes a separate file for each."
              : "Elige el nivel y el máximo de Shorts. Studio selecciona la mejor jugada de cada ronda que cumple el filtro, las graba en CS2 en una sesión y crea un archivo por jugada."}
          </p>
          <div className="workbench">
            <div className="row">
              <strong>
                <Film /> mirage.dem
              </strong>
              <small>{en ? "Example match" : "Partida de ejemplo"}</small>
            </div>
            <div className="inputs">
              <label>
                {en ? "Minimum level" : "Nivel mínimo"}
                <select value={level} onChange={(e) => filter(Number(e.target.value), limit)}>
                  {levels.map((v, i) => (
                    <option value={v} key={v}>
                      {options[i]}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                {en ? "Shorts limit" : "Máximo de Shorts"}
                <select value={limit} onChange={(e) => filter(level, Number(e.target.value))}>
                  {limits.map((v) => (
                    <option key={v}>{v}</option>
                  ))}
                </select>
              </label>
            </div>
            <div className="bars" aria-hidden="true">
              {Array.from({ length: 20 }, (_, i) => {
                const point = plays.find((p) => p.round === i + 1);
                return (
                  <i
                    key={i}
                    style={{ height: (point ? (point.score - 0.4) * 210 : 10 + ((i * 7) % 23)) + "%" }}
                    className={point && selected.includes(point) ? "lit" : ""}
                  />
                );
              })}
            </div>
            <div className="row status">
              <span aria-live="polite">
                {selected.length} {en ? "plays selected" : "jugadas elegidas"}
              </span>
              <small>MP4 · 9:16</small>
            </div>
            <div className="rounds">
              {selected.map((item, i) => (
                <button
                  key={item.round}
                  aria-pressed={i === index}
                  onClick={() => {
                    setIndex(i);
                    film.current?.pause();
                    setMotion(false);
                  }}
                >
                  <b>R{item.round}</b> {item.title}
                </button>
              ))}
            </div>
          </div>
        </div>
        <div className="inspector">
          <div className="row">
            <span className="micro">
              Mirage / R{play.round} · {play.time}
            </span>
            <button
              className="subtle"
              aria-pressed={apart}
              onClick={() => {
                film.current?.pause();
                setMotion(false);
                setApart(!apart);
              }}
            >
              <Layers />
              {layerAction[Number(apart)]}
            </button>
          </div>
          <div className={"space" + (apart ? " apart" : "")}>
            <div className="phone">
              <div className="sheet footage">
                <img src={"/film/play-" + (index % 3) + ".webp"} alt="" loading="lazy" />
                <video
                  ref={film}
                  className={motion ? "show" : ""}
                  muted
                  playsInline
                  src="/film/vertical.mp4"
                  preload="none"
                  aria-label={
                    en
                      ? "Sample vertical composition using one illustrative Mirage clip"
                      : "Composición vertical de muestra con un fragmento ilustrativo de Mirage"
                  }
                  onPlay={() => setMotion(true)}
                  onPause={() => setMotion(false)}
                />
              </div>
              <div className="sheet">
                <div className="score" hidden={!on[0]}>
                  <b>CT</b> {Math.floor((play.round - 1) * 0.52)} <small>R{play.round}</small>{" "}
                  {Math.ceil((play.round - 1) * 0.48)} <b>T</b>
                </div>
                <strong className="badge" hidden={!on[1]}>
                  {play.title}
                </strong>
              </div>
              <div className="sheet">
                <div className="subtitle" hidden={!on[2]}>
                  {en ? "Let's go!" : "¡Vamos!"}
                </div>
                {on[3] && (
                  <img className="stamp" src="/brand/cliphub-mark.svg" width={34} height={34} alt="SocialPro Studio" />
                )}
              </div>
            </div>
          </div>
          <div className="switches">
            {layers.map((l, i) => (
              <button key={l} aria-pressed={on[i]} onClick={() => setOn(on.map((v, j) => (i === j ? !v : v)))}>
                {on[i] && <Check />}
                {l}
              </button>
            ))}
          </div>
          <button className="textlink" onClick={playVideo}>
            {motion ? <RotateCcw /> : <Play />}
            {videoAction[Number(motion)]}
          </button>
          <small>
            {en
              ? "Simulated layers and rounds. One sample clip for all styles."
              : "Capas y rondas simuladas. El mismo clip para probar cada estilo."}
          </small>
        </div>
      </div>
    </section>
  );
}

export function Broadcast({ en }: Locale) {
  const [theme, setTheme] = useState("Focus");
  const [watch, setWatch] = useState(false);
  const previewNote = en ? "HUD preview · Sample data" : "Vista previa del HUD · Datos de ejemplo";
  const matchNote = en ? "Original footage · Mirage · 8 s · Silent" : "Grabación original · Mirage · 8 s · Sin audio";
  const video = useSinglePlayer();
  return (
    <section id="demo-completa" className="block wide">
      <div className="shell">
        <div className="eyebrow">
          <span className="dash" />
          Full Demo · 16:9
        </div>
        <div className="split heading">
          <h2>
            {en ? "Your match," : "Tu partida,"}
            <br />
            <em>{en ? "broadcast style." : "como en la tele."}</em>
          </h2>
          <p>
            {en
              ? "Choose a POV and record every round for YouTube. Compare actual HUD designs on the same still, or play the match excerpt."
              : "Elige un POV y graba todas las rondas para YouTube. Compara los diseños de HUD de Studio sobre el mismo fondo o reproduce el fragmento de partido."}
          </p>
        </div>
        <div className="switches">
          {["Focus", "Tournament", "Arena", "Carbon", en ? "No HUD" : "Sin HUD"].map((t) => (
            <button
              key={t}
              aria-pressed={!watch && t === theme}
              onClick={() => {
                video.current?.pause();
                setWatch(false);
                setTheme(t);
              }}
            >
              {t}
            </button>
          ))}
          <button
            aria-pressed={watch}
            onClick={() => {
              setWatch(true);
              event("preview");
              void video.current?.play().catch(() => undefined);
            }}
          >
            <Play />
            {en ? "Watch real POV" : "Ver POV real"}
          </button>
        </div>
        <div className="monitor">
          {!watch && (
            <>
              <img src="/shots/mirage.webp" loading="lazy" alt="Mirage" />
              {!theme.includes(" HUD") && (
                <img loading="lazy" src={"/shots/" + theme.toLowerCase() + ".webp"} alt={"HUD " + theme} />
              )}
            </>
          )}
          <video
            ref={video}
            hidden={!watch}
            controls
            muted
            playsInline
            poster="/film/pro.webp"
            preload="none"
            aria-label={
              en
                ? "Studio broadcast excerpt on Mirage with game HUD and player statistics"
                : "Fragmento de una partida real de Mirage con el HUD de retransmisión de Studio"
            }
          >
            <source src="/film/pro.webm" type="video/webm" />
            <source src="/film/pro.mp4" type="video/mp4" />
          </video>
        </div>
        <small>{watch ? matchNote : previewNote}</small>
      </div>
    </section>
  );
}

export function Streams({ en }: Locale) {
  const [tall, setTall] = useState(false);
  return (
    <section id="streams" className="block">
      <div className="shell split">
        <div>
          <div className="eyebrow">
            <span className="dash" />
            Twitch · Kick · YouTube
          </div>
          <h2>
            {en ? "Your stream," : "Tu directo,"}
            <br />
            <em>{en ? "cut for mobile." : "en vertical."}</em>
          </h2>
          <p>
            {en
              ? "Paste a VOD link or open an MP4. Review the plays, frame your camera and correct subtitles before rendering. No CS2 installation required."
              : "Pega el enlace de un VOD o abre un MP4. Revisa las jugadas, encuadra tu cámara y corrige los subtítulos antes de montar el vídeo. No necesitas instalar CS2."}
          </p>
          <div className="switches">
            <button aria-pressed={!tall} onClick={() => setTall(false)}>
              <Maximize />
              Stream · 16:9
            </button>
            <button aria-pressed={tall} onClick={() => setTall(true)}>
              <Scan />
              Short · 9:16
            </button>
          </div>
          <a className="textlink" href="#descargar">
            {en ? "Get Studio" : "Descargar Studio"}
            <ArrowRight />
          </a>
        </div>
        <div>
          <div className="reframe">
            <div className={"stream" + (tall ? " tall" : "")}>
              <img loading="lazy" className="game" src="/shots/og-base.jpg" alt="Mirage" />
              <img
                loading="lazy"
                className="cam"
                src="/film/desk.webp"
                alt={en ? "Illustrative camera angle" : "Ejemplo de encuadre de cámara"}
              />
              <span>
                <Video />
                {en ? "Camera" : "Cámara"}
              </span>
            </div>
          </div>
          <small className="center">
            {en ? "Framing example" : "Simulación de encuadre"} <ChevronRight /> {tall ? "9:16" : "16:9"}
          </small>
        </div>
      </div>
    </section>
  );
}
