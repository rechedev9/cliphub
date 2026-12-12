"use client";

import { Check, Copy, Download, FileVideo, Play, Upload } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { event } from "@/lib/events";
import { clipRange, exampleSelection, looks, moments, type Look } from "@/lib/playground";
import { captureFormat, paintShort, startRecording } from "@/lib/short-render";
import type { Locale } from "@/lib/site";

type Moment = (typeof moments)[number];

export function Playground({ en }: Locale) {
  const [moment, setMoment] = useState(moments[0]);
  const [look, setLook] = useState(looks[0]);
  const [own, setOwn] = useState("");
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState("");
  const input = useRef<HTMLInputElement>(null);
  const fileLabel = en ? "Change" : "Cambiar";

  useEffect(() => {
    const selection = exampleSelection(location.search);
    setMoment(selection.moment);
    setLook(selection.look);
  }, []);

  useEffect(() => () => {
    if (own) URL.revokeObjectURL(own);
  }, [own]);

  function choose(item: Moment) {
    setOwn("");
    setMoment(item);
    setCopied("");
  }

  async function copy() {
    const url = new URL(location.pathname, location.origin);
    url.searchParams.set("clip", moment.id);
    url.searchParams.set("style", look.id);
    url.hash = "playground";
    try {
      await navigator.clipboard.writeText(url.href);
      setCopied(en ? "Sample and style link copied" : "Enlace de jugada y estilo copiado");
      event("copy_link");
    } catch {
      setCopied(url.href);
    }
  }

  return (
    <section className="lab block" id="playground" aria-labelledby="lab-heading">
      <div className="shell lab-grid">
        <div className="lab-head">
          <div className="eyebrow"><span className="dash" />Studio Playground</div>
          <h2 id="lab-heading">{en ? "Make your " : "Crea tu "}<em>{en ? "first Short." : "primer Short."}</em></h2>
          <p>{en ? "Pick a play or open your own video. Try it here, without an account or installation." :
            "Elige una jugada o abre un vídeo de tu equipo. Pruébalo aquí, sin cuenta ni instalación."}</p>
        </div>
        <div className="lab-options">
          <fieldset className="lab-sources" disabled={busy}>
            <legend><b>01</b>{en ? "Choose your footage" : "Elige tu vídeo"}</legend>
            <div className="media-picker">
              {moments.map((item) => (
                <button key={item.id} aria-pressed={!own && moment.id === item.id} onClick={() => choose(item)}>
                  <img loading="lazy" src={"/film/" + item.id + ".webp"} alt="" />
                  {en ? item.en : item.es}
                  {!own && moment.id === item.id && <Check />}
                </button>
              ))}
              <button className="add-file" aria-pressed={!!own} onClick={() => input.current?.click()}>
                <Upload />{own ? fileLabel : "MP4"}
              </button>
              <input ref={input} hidden type="file" accept="video/mp4,video/webm" onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) setOwn(URL.createObjectURL(file));
                e.target.value = "";
                setCopied("");
              }} />
            </div>
            <small>{en ? "Your file stays in this browser." : "Tu archivo se queda en este navegador."}</small>
          </fieldset>
          <fieldset className="lab-styles" disabled={busy}>
            <legend><b>02</b>{en ? "Choose a style" : "Elige el estilo"}</legend>
            <div className="look-picker">
              {looks.map((style) => (
                <button key={style.id} onClick={() => { setLook(style); setCopied(""); }}
                  aria-pressed={style.id === look.id}>
                  <i style={{ backgroundColor: style.color }} />{style.name}
                </button>
              ))}
            </div>
          </fieldset>
          {!own && (
            <div className="share-sample">
              <button className="textlink" onClick={copy}>
                <Copy />{en ? "Copy sample and style link" : "Copiar enlace de jugada y estilo"}
              </button>
              <small role="status">{copied}</small>
            </div>
          )}
        </div>
        <ShortEditor key={own || moment.id} {...{ own, en, moment, look, busy, setBusy }} />
      </div>
    </section>
  );
}

type EditorProps = Locale & {
  own: string;
  moment: Moment;
  look: Look;
  busy: boolean;
  setBusy: (busy: boolean) => void;
};

function ShortEditor({ own, en, moment, look, busy, setBusy }: EditorProps) {
  const player = useRef<HTMLVideoElement>(null);
  const still = useRef<HTMLImageElement>(null);
  const display = useRef<HTMLCanvasElement>(null);
  const record = useRef<null | ((completed?: boolean) => void)>(null);
  const run = useRef(0);
  const map = moment.src === "anubis" ? "Anubis" : "Mirage";
  const [title, setTitle] = useState(own ? "Highlight" : map);
  const [length, setLength] = useState(own ? 0 : moment.start + 8);
  const [offset, setOffset] = useState(50);
  const [start, setStart] = useState(own ? 0 : moment.start);
  const [elapsed, setElapsed] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [problem, setProblem] = useState("");
  const [download, setDownload] = useState("");
  const [format, setFormat] = useState<string>();
  const [checked, setChecked] = useState(false);
  const range = clipRange(length, start);
  const unavailable = en ? "Could not read the video. Try an H.264 MP4." : "No se pudo leer el vídeo. Prueba con un MP4 H.264.";
  const interrupted = en ? "Export interrupted. Keep this tab open and try again." :
    "Exportación interrumpida. Mantén esta pestaña visible y vuelve a intentarlo.";

  useEffect(() => {
    const video = player.current;
    const canvas = display.current;
    if (!video || !canvas) return;
    const stopRecording = () => {
      run.current++;
      record.current?.();
      record.current = null;
    };
    setFormat(captureFormat());
    setChecked(true);
    if (own) {
      video.src = own;
      video.preload = "auto";
      video.load();
    }
    const cancel = () => {
      if (!document.hidden) return;
      if (record.current) {
        stopRecording();
        setBusy(false);
        setProblem(interrupted);
      }
      video.pause();
    };
    const observer = new IntersectionObserver(([entry]) => {
      if (!entry.isIntersecting && !record.current) video.pause();
    });
    observer.observe(canvas);
    document.addEventListener("visibilitychange", cancel);
    return () => {
      observer.disconnect();
      document.removeEventListener("visibilitychange", cancel);
      stopRecording();
      video.pause();
    };
  }, [own, setBusy, interrupted]);

  useEffect(() => {
    setDownload("");
  }, [look, title, offset, start]);

  useEffect(() => () => {
    if (download) URL.revokeObjectURL(download);
  }, [download]);

  useEffect(() => {
    const video = player.current;
    const canvas = display.current;
    if (!video || !canvas) return;
    const image = still.current;
    let id = 0;
    const draw = () => {
      if (video.readyState >= 2) paintShort({ canvas, source: video, style: look, title, offset });
      else if (image?.complete) paintShort({ canvas, source: image, style: look, title, offset });
    };
    const tick = () => {
      draw();
      if (video.currentTime >= range.end && range.duration > 0) video.pause();
      else if (!video.paused) id = requestAnimationFrame(tick);
    };
    draw();
    if (playing) tick();
    image?.addEventListener("load", draw);
    video.addEventListener("seeked", draw);
    video.addEventListener("loadeddata", draw);
    return () => {
      cancelAnimationFrame(id);
      image?.removeEventListener("load", draw);
      video.removeEventListener("seeked", draw);
      video.removeEventListener("loadeddata", draw);
    };
  }, [look, title, offset, range.end, range.duration, playing]);

  function fail(message: string) {
    run.current++;
    record.current?.();
    record.current = null;
    player.current?.pause();
    setBusy(false);
    setProblem(message);
  }

  async function play(exporting: boolean) {
    const video = player.current;
    const canvas = display.current;
    if (!video || !canvas || busy) return;
    if (!exporting && !video.paused) {
      video.pause();
      return;
    }
    if (exporting && !format) return;
    const token = ++run.current;
    if (exporting) {
      setBusy(true);
      record.current = () => video.pause();
    }
    setProblem("");
    try {
      if (!video.src) video.src = "/film/" + moment.src + ".mp4";
      if (exporting || video.currentTime < range.from || video.currentTime >= range.end - 0.05) {
        setElapsed(0);
        video.currentTime = range.from;
      }
      await video.play();
      if (token !== run.current || !exporting || !format) return;
      if (document.hidden || video.paused) return fail(interrupted);
      paintShort({ canvas, source: video, style: look, title, offset });
      const done = (blob?: Blob) => {
        if (token !== run.current) return;
        setBusy(false);
        record.current = null;
        if (blob?.size) {
          setDownload(URL.createObjectURL(blob));
          event("sample_export");
        } else setProblem(interrupted);
      };
      record.current = startRecording({ canvas, type: format, done });
    } catch {
      if (token === run.current) fail(exporting ? interrupted : unavailable);
    }
  }

  const extension = format?.includes("mp4") ? "mp4" : "webm";
  const label = en ? "Preview" : "Vista previa";
  const createLabel = en ? "Create Short" : "Crear Short";
  const pause = en ? "Pause" : "Pausar";
  const progress = range.duration ? Math.min(100, 100 * elapsed / range.duration) : 0;
  const filename = "SocialPro-" + (own ? "clip" : moment.id) + "-" + look.id + "." + extension;

  return (
    <>
      <div className="lab-display">
        {!own && <img className="source-frame" ref={still} alt="" loading="lazy" src={"/film/" + moment.id + ".webp"} />}
        <video ref={player} hidden playsInline preload="none" muted
          aria-label={en ? "Source video for the short you can create in this browser" : "Vídeo de origen para el Short que puedes crear en el navegador"}
          onLoadedMetadata={({ currentTarget: v }) => {
            if (Number.isFinite(v.duration)) setLength(v.duration);
            else fail(unavailable);
          }}
          onError={() => fail(unavailable)}
          onPlay={() => setPlaying(true)}
          onPause={({ currentTarget: v }) => {
            if (!v.paused) return;
            setPlaying(false);
            record.current?.(v.ended || v.currentTime >= range.end);
          }}
          onTimeUpdate={({ currentTarget: v }) => setElapsed(Math.max(0, v.currentTime - range.from))} />
        <button className="lab-phone" disabled={busy} aria-label={playing ? pause : label} onClick={() => play(false)}>
          <canvas width="540" height="960" ref={display} />
          {!playing && <span><Play fill="currentColor" /></span>}
          <i style={{ width: progress + "%" }} />
        </button>
        <div className="lab-meta">9:16 <span>/</span> {Math.round(range.duration * 10) / 10} s <span>/</span> {en ? "Silent" : "Sin audio"}</div>
      </div>
      <div className="lab-export">
        <fieldset disabled={busy}>
          {look.id !== "clean" && (
            <label>{en ? "On-screen title" : "Título en pantalla"}
              <input type="text" maxLength={26} value={title} onChange={(e) => setTitle(e.target.value)} />
            </label>
          )}
          {own && (
            <>
              <label>{en ? "Framing" : "Encuadre"}
                <input type="range" min="0" max="100" value={offset} onChange={(e) => setOffset(e.target.valueAsNumber)} />
              </label>
              {length > 8 && (
                <label>{en ? "Start" : "Inicio"} · {start.toFixed(1)} s
                  <input type="range" min="0" max={length - 8} step="0.1" value={start}
                    onChange={(e) => {
                      const video = player.current;
                      if (!video) return;
                      video.pause();
                      setStart(e.target.valueAsNumber);
                      video.currentTime = e.target.valueAsNumber;
                    }} />
                </label>
              )}
            </>
          )}
        </fieldset>
        <div className="actions">
          {download ? (
            <a className="btn primary" href={download} download={filename}>
              <Download />{en ? "Save" : "Guardar"} {extension.toUpperCase()}
            </a>
          ) : null}
          {!download && format && (
            <button className="btn primary" disabled={busy || !range.duration} onClick={() => play(true)}>
              <FileVideo />{busy ? Math.floor(progress) + " %" : createLabel}
            </button>
          )}
          {busy ? (
            <button className="btn outline" onClick={() => fail("")}>{en ? "Cancel" : "Cancelar"}</button>
          ) : (
            <a href="#descargar" className="textlink">{en ? "Get Studio" : "Descargar Studio"} <Download /></a>
          )}
        </div>
        {problem && <small role="alert">{problem}</small>}
        {checked && !format && <small>{en ? "Preview only in this browser. Export from Studio on Windows." :
          "Este navegador solo permite la vista previa. Exporta desde Studio en Windows."}</small>}
      </div>
    </>
  );
}
