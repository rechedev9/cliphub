"use client";

import { useEffect, useRef, useState, type CSSProperties } from "react";
import { ArrowDown, ArrowLeftRight, Download, Pause, Play, RotateCcw, X } from "lucide-react";
import { event } from "@/lib/events";
import { type Locale } from "@/lib/site";
import { cropWindow } from "@/lib/samples";

export function Results({ en, onOpen }: Locale & { onOpen: () => void }) {
  const panel = useRef<HTMLDialogElement>(null);
  const clip = useRef<HTMLVideoElement>(null);
  const portrait = useRef<HTMLCanvasElement>(null);
  const [offset, setOffset] = useState(50);
  const [playing, setPlaying] = useState(false);
  const [time, setTime] = useState(0);
  const [failed, setFailed] = useState(false);
  const [ready, setReady] = useState(false);
  const [duration, setDuration] = useState(8);
  const label = en ? "See the result" : "Ver resultado";
  const cropLabel = en ? "Vertical framing" : "Encuadre vertical";
  const idleLabel = en ? "Play sample" : "Reproducir ejemplo";
  const pauseLabel = en ? "Pause" : "Pausar";
  const playLabel = playing ? pauseLabel : idleLabel;
  const PlayIcon = time >= duration ? RotateCcw : Play;
  const guide = cropWindow({ width: 100, height: 100 * 9 / 16 }, offset);
  const guideStyle: CSSProperties & { "--guide": string } = { "--guide": guide.width + "%" };

  useEffect(() => {
    const video = clip.current;
    const canvas = portrait.current;
    if (!video || !canvas) return;
    const context = canvas.getContext("2d");
    let id = 0;
    function draw() {
      if (!video || !canvas || !context || video.readyState < 2) return;
      const { x, width } = cropWindow({ width: video.videoWidth, height: video.videoHeight }, offset);
      context.drawImage(video, x, 0, width, video.videoHeight, 0, 0, canvas.width, canvas.height);
    }
    function animate() {
      draw();
      if (playing) id = requestAnimationFrame(animate);
    }
    function stop() {
      if (document.hidden) video?.pause();
    }
    animate();
    video.addEventListener("seeked", draw);
    video.addEventListener("loadeddata", draw);
    document.addEventListener("visibilitychange", stop);
    return () => {
      cancelAnimationFrame(id);
      video.removeEventListener("seeked", draw);
      video.removeEventListener("loadeddata", draw);
      document.removeEventListener("visibilitychange", stop);
    };
  }, [offset, playing]);

  const open = () => {
    const dialog = panel.current;
    const video = clip.current;
    if (!dialog || !video) return;
    onOpen();
    event("compare_formats");
    dialog.showModal();
    dialog.scrollTop = 0;
    if (!video.currentSrc || video.error) {
      setFailed(false);
      setReady(false);
      video.preload = "auto";
      video.src = "/film/pro.mp4";
      video.load();
      video.currentTime = 1.65;
    }
  };

  return (
    <>
      <button className="see-result" onClick={open} aria-haspopup="dialog">
        <span className="stills" aria-hidden="true">
          <img alt="" src="/film/play-0.webp" />
          <img alt="" src="/film/play-2.webp" />
        </span>
        <span>{label}<small>Short · Full Demo</small></span>
        <ArrowDown />
      </button>
      <dialog className="results" ref={panel} aria-labelledby="sample-title"
        onClose={() => clip.current?.pause()}>
        <div className="row">
          <div className="eyebrow"><span className="dash" />Mirage · CS2 · 8 s</div>
          <button className="close-sample" aria-label={en ? "Close" : "Cerrar"} onClick={() => panel.current?.close()}>
            <X />
          </button>
        </div>
        <h2 id="sample-title">
          {en ? "One play. " : "Una jugada. "}<em>{en ? "Two formats." : "Dos formatos."}</em>
        </h2>
        <p id="drag-tip">{en
          ? "Drag the green frame to choose what goes into your Short."
          : "Arrastra el marco verde para elegir qué se ve en tu Short."}</p>
        <div className="comparison" aria-busy={!ready && !failed}>
          <div className="wide-shot">
            <div className="row"><strong>Full Demo</strong><span>16:9</span></div>
            <div className="crop-editor" style={guideStyle}>
              <video
                muted playsInline preload="none" ref={clip}
                aria-label={en ? "Eight seconds of a Studio broadcast recording on Mirage" : "Ocho segundos de una partida de Mirage grabada con Studio"}
                onLoadedMetadata={({ currentTarget }) => setDuration(currentTarget.duration)}
                onLoadedData={() => setReady(true)}
                onTimeUpdate={({ currentTarget }) => setTime(currentTarget.currentTime)}
                onPlay={() => setPlaying(true)}
                onPause={() => setPlaying(false)}
                onError={() => setFailed(true)}
              />
              <div className="crop-frame" style={{ left: guide.x + "%" }}>
                <ArrowLeftRight />
              </div>
              <input type="range" min="0" max="100" step="1" value={offset}
                aria-label={cropLabel} aria-describedby="drag-tip" aria-valuetext={offset + "%"}
                onChange={(e) => setOffset(e.target.valueAsNumber)} />
            </div>
          </div>
          <div className="portrait-shot">
            <div className="row"><strong>Short</strong><span>9:16</span></div>
            <div className="sample-device" style={{ backgroundPosition: offset + "% center" }}>
              <canvas ref={portrait} width="405" height="720" role="img"
                aria-label={en ? "Vertical crop of the same play" : "Recorte vertical de la misma jugada"} />
              <span>Mirage</span>
            </div>
          </div>
          <div className="scrubber">
            <button aria-label={playLabel} onClick={() => {
              const video = clip.current;
              if (!video) return;
              if (video.paused) void video.play().catch((err: Error) => {
                if (err.name !== "AbortError") setFailed(true);
              });
              else video.pause();
            }}>
              {playing ? <Pause /> : <PlayIcon fill={time >= duration ? "none" : "currentColor"} />}
            </button>
            <input type="range" min="0" max={duration} step="0.01" value={time}
              aria-label={en ? "Playback position" : "Posición de reproducción"}
              aria-valuetext={time.toFixed(1) + " s"}
              onChange={(e) => {
                const t = e.target.valueAsNumber;
                if (clip.current) clip.current.currentTime = t;
                setTime(t);
              }} />
            <span>0:0{Math.floor(time)} / 0:0{Math.round(duration)}</span>
          </div>
        </div>
        <div className="result-footer">
          {ready || failed ? (
            <small>{en ? "Studio clip with a simulated vertical crop. Silent." : "Fragmento de Studio con recorte vertical simulado. Sin audio."}</small>
          ) : (
            <small role="status">{en ? "Loading the clip…" : "Cargando el vídeo…"}</small>
          )}
          <a className="btn primary" href="#descargar" onClick={() => panel.current?.close()}>
            <Download />{en ? "Get Studio" : "Descargar Studio"}
          </a>
        </div>
        {failed && <p role="alert"><a className="textlink" href="/film/pro.mp4">{en ? "Open the original clip" : "Abrir el vídeo original"}</a></p>}
      </dialog>
    </>
  );
}
