import type { Look } from "./playground";

export function captureFormat() {
  if (typeof MediaRecorder === "undefined" || !HTMLCanvasElement.prototype.captureStream) return;
  return ["video/mp4;codecs=avc1.42E01F", "video/webm;codecs=vp8", "video/webm"].find(
    (type) => MediaRecorder.isTypeSupported(type),
  );
}

type Frame = {
  canvas: HTMLCanvasElement;
  source: HTMLVideoElement | HTMLImageElement;
  style: Look;
  title: string;
  offset: number;
};

export function paintShort({ canvas, source, style, title, offset }: Frame) {
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  const w = source instanceof HTMLVideoElement ? source.videoWidth : source.naturalWidth;
  const h = source instanceof HTMLVideoElement ? source.videoHeight : source.naturalHeight;
  if (!w || !h) return;
  const width = Math.min(w, h * 9 / 16);
  const height = width * 16 / 9;
  ctx.drawImage(source, (w - width) * offset / 100, (h - height) / 2, width, height, 0, 0, 540, 960);
  if (style.id === "clean") return;
  ctx.save();
  const ice = style.id === "ice";
  const shade = ctx.createLinearGradient(0, 560, 0, 960);
  shade.addColorStop(0, "transparent");
  shade.addColorStop(1, "#020711d9");
  ctx.fillStyle = shade;
  ctx.fillRect(0, 560, 540, 400);
  ctx.translate(ice ? 36 : 270, 746);
  ctx.textAlign = ice ? "left" : "center";
  ctx.textBaseline = "middle";
  const text = title.trim().toUpperCase() || "HIGHLIGHT";
  ctx.font = "italic 900 60px " + getComputedStyle(canvas).getPropertyValue("--display") + ", sans-serif";
  const size = Math.min(414, ctx.measureText(text).width);
  ctx.fillStyle = style.color;
  if (ice) {
    ctx.fillRect(-10, -70, 5, 107);
    ctx.fillStyle = "white";
    ctx.fillText(text, 10, 0, 414);
  } else {
    ctx.save();
    ctx.transform(1, 0, -0.15, 1, 0, 0);
    ctx.fillRect(-size / 2 - 20, -35, size + 40, 76);
    ctx.restore();
    ctx.fillStyle = "#07150e";
    ctx.fillText(text, 0, 0, 414);
  }
  ctx.font = "bold 22px Consolas, monospace";
  ctx.fillStyle = ice ? style.color : "white";
  ctx.fillText("C S 2    /    P O V", ice ? 10 : 0, -58);
  ctx.restore();
}

type Recording = {
  canvas: HTMLCanvasElement;
  type: string;
  done: (file?: Blob) => void;
};

export function startRecording({ canvas, type, done }: Recording) {
  const stream = canvas.captureStream(30);
  const parts: Blob[] = [];
  let completed = false;
  let failed = false;
  const release = () => stream.getTracks().forEach((track) => track.stop());
  try {
    const recorder = new MediaRecorder(stream, { mimeType: type, videoBitsPerSecond: 3200000 });
    recorder.ondataavailable = ({ data }) => {
      if (data.size) parts.push(data);
    };
    recorder.onerror = () => { failed = true; };
    recorder.onstop = () => {
      release();
      done(completed && !failed && parts.length ? new Blob(parts, { type }) : undefined);
    };
    recorder.start();
    return (finished = false) => {
      if (recorder.state === "inactive") return;
      completed = finished;
      recorder.stop();
    };
  } catch (error) {
    release();
    throw error;
  }
}
