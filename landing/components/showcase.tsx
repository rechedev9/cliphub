"use client";

import { useRef, useState } from "react";
import { ArrowRight, Expand, Play, X } from "lucide-react";
import { type Locale, route } from "@/lib/site";
import { event } from "@/lib/events";

const clips = [
  { id: "pro", poster: "broadcast", duration: "0:08", name: "Full Demo", format: "16:9", href: "#demo-completa",
    es: ["Mirage en primera persona", "Comparar los HUD"], en: ["Mirage player POV", "Compare HUDs"] },
  { id: "anubis", poster: "canal", duration: "0:25", name: "Short", format: "9:16", href: "?clip=canal&style=clean#playground",
    es: ["Anubis en vertical", "Probar esta jugada"], en: ["Anubis in portrait", "Try this play"] },
  { id: "facecam", poster: "facecam", duration: "0:11", name: "Stream", format: "9:16", href: "#streams",
    es: ["Directo con cámara", "Ver el encuadre"], en: ["Stream with facecam", "Explore framing"] },
];

const screens = [
  { id: "matches", es: ["Partidas pro", "Busca una partida por equipo o mapa y elige qué demo quieres revisar."],
    en: ["Pro matches", "Browse by team or map and pick the demo you want to review."] },
  { id: "stats", es: ["Estadísticas", "Compara a los diez jugadores y decide desde qué perspectiva contar el partido."],
    en: ["Stats", "Compare all ten players and decide whose perspective to show."] },
  { id: "replay", es: ["Replay", "Recorre la ronda en el mapa y localiza el momento que quieres enseñar."],
    en: ["Replay", "Follow a round on the map and find the moment you want to show."] },
];

export function Gallery({ en }: Locale) {
  const panel = useRef<HTMLDialogElement>(null);
  const player = useRef<HTMLVideoElement>(null);
  const [selected, setSelected] = useState(clips[0]);
  const lang = en ? "en" : "es";
  const [title, action] = selected[lang];
  function show(clip: (typeof clips)[number]) {
    const video = player.current;
    if (!video) return;
    setSelected(clip);
    video.src = "/film/" + clip.id + ".mp4";
    panel.current?.showModal();
    event("preview");
    void video.play().catch(() => video.load());
  }
  return (
    <section className="block examples" id="ejemplos">
      <div className="shell">
        <div className="eyebrow"><span className="dash" />{en ? "Real footage · Silent" : "Vídeos reales · Sin audio"}</div>
        <h2>{en ? "Made with " : "Hecho con "}<em>Studio.</em></h2>
        <div className="film-grid">
          {clips.map((item) => (
            <article key={item.id}>
              <button onClick={() => show(item)} aria-haspopup="dialog" aria-label={(en ? "Watch " : "Ver ") + item[lang][0]}>
                <img src={"/film/" + item.poster + ".webp"} alt="" loading="lazy" />
                <span className="micro">{item.name} · {item.format}</span>
                <span className="watch"><Play fill="currentColor" /></span>
                <span className="duration">{item.duration}</span>
              </button>
              <h3>{item[lang][0]}</h3>
              <a className="textlink" href={item.href}>{item[lang][1]}<ArrowRight /></a>
            </article>
          ))}
        </div>
      </div>
      <dialog ref={panel} className="show-player" aria-label={title} onClose={() => player.current?.pause()}>
        <div className="row">
          <strong>{title}</strong>
          <button className="close-sample" aria-label={en ? "Close video" : "Cerrar vídeo"} onClick={() => panel.current?.close()}><X /></button>
        </div>
        <video ref={player} controls muted playsInline preload="none"
          aria-label={(en ? "Silent video produced in SocialPro Studio · " : "Vídeo sin audio creado con SocialPro Studio · ") + title} />
        <a className="textlink" href={selected.href} onClick={() => panel.current?.close()}>{action}<ArrowRight /></a>
      </dialog>
    </section>
  );
}

export function Inside({ en }: Locale) {
  const [screen, setScreen] = useState(screens[2]);
  const panel = useRef<HTMLDialogElement>(null);
  const lang = en ? "en" : "es";
  const [name, text] = screen[lang];
  return (
    <section className="block inside" id="por-dentro">
      <div className="shell split">
        <div>
          <div className="eyebrow"><span className="dash" />{en ? "Match analysis" : "Análisis de partidas"}</div>
          <h2>Studio <em>{en ? "up close." : "por dentro."}</em></h2>
          <div className="switches">
            {screens.map((s) => <button key={s.id} aria-pressed={s === screen} onClick={() => setScreen(s)}>{s[lang][0]}</button>)}
          </div>
          <p aria-live="polite">{text}</p>
          <small>{en ? "Actual screens from a previous Spanish version. The interface may differ." :
            "Capturas reales de una versión anterior. La interfaz actual puede variar."}</small>
          <a className="textlink" href={route(en, "cs2-demo-to-video")}>{en ? "From demo to video" : "De la demo al vídeo"}<ArrowRight /></a>
        </div>
        <button className="app-screen" onClick={() => panel.current?.showModal()} aria-haspopup="dialog">
          <img src={"/shots/" + screen.id + ".webp"} alt={name} loading="lazy" />
          <span><Expand />{en ? "Expand" : "Ampliar"}</span>
        </button>
      </div>
      <dialog className="show-player" ref={panel} aria-label={name}>
        <div className="row">
          <strong>{name}</strong>
          <button className="close-sample" aria-label={en ? "Close image" : "Cerrar imagen"} onClick={() => panel.current?.close()}><X /></button>
        </div>
        <img src={"/shots/" + screen.id + ".webp"} alt={name} loading="lazy" />
      </dialog>
    </section>
  );
}
