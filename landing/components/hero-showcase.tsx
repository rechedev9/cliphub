"use client";

import { useEffect, useRef, useState } from "react";
import FilmBackdrop from "@/components/film";
import { PhoneClip } from "@/components/hud";
import type { Film } from "@/lib/content";

interface PhoneItem {
  badge: string;
  position: string;
  startAt: number;
}

interface HeroShowcaseProps {
  film: Film;
  phones: readonly PhoneItem[];
}

type Stage = "generate" | "morph" | "youtube" | "uploaded";
type StepIndex = 0 | 1 | 2;

const STAGE_MS: Record<Stage, number> = {
  generate: 4600,
  morph: 430,
  youtube: 2200,
  uploaded: 5200,
};

const NEXT_STAGE: Record<Stage, Stage> = {
  generate: "morph",
  morph: "youtube",
  youtube: "uploaded",
  uploaded: "generate",
};

const STEPS: readonly { index: StepIndex; stage: Stage; code: string; label: string; ms: number }[] = [
  { index: 0, stage: "generate", code: "01", label: "Genera 9:16 + 16:9", ms: STAGE_MS.generate },
  { index: 1, stage: "youtube", code: "02", label: "YouTube", ms: STAGE_MS.morph + STAGE_MS.youtube },
  { index: 2, stage: "uploaded", code: "03", label: "Publicado", ms: STAGE_MS.uploaded },
];

const FAN_SLOTS = [
  "-rotate-[7deg] translate-y-2.5",
  "z-10 scale-[1.07]",
  "rotate-[7deg] translate-y-2.5",
] as const;

const UPLOAD_ITEMS = ["Short #1", "Short #2", "Short #3", "16:9 POV"] as const;
const SHORT_VIEWS = ["12 mil", "28 mil", "19 mil"] as const;
const SPARK_ANGLES = [-155, -125, -35, -18, 25, 145] as const;

function stepForStage(stage: Stage): StepIndex {
  if (stage === "generate") return 0;
  if (stage === "uploaded") return 2;
  return 1;
}

function shortsMotion(stage: Stage): string {
  if (stage === "generate") return "translate-x-0 translate-y-0 skew-x-0 scale-100 opacity-100 duration-500";
  if (stage === "morph") return "translate-x-10 -translate-y-7 -skew-x-12 scale-95 opacity-0 duration-300";
  return "-translate-y-6 scale-90 opacity-0 duration-300";
}

function wideMotion(stage: Stage): string {
  if (stage === "generate") return "translate-x-0 translate-y-0 skew-x-0 scale-100 opacity-100 duration-500";
  if (stage === "morph") return "-translate-x-10 translate-y-7 skew-x-12 scale-95 opacity-0 duration-300";
  return "translate-y-6 scale-90 opacity-0 duration-300";
}

function youtubeMotion(stage: Stage): string {
  if (stage === "youtube") return "z-20 pointer-events-auto scale-100 opacity-100 duration-200";
  if (stage === "uploaded") return "z-0 pointer-events-none scale-[1.65] opacity-0 duration-500";
  return "z-0 pointer-events-none scale-90 opacity-0 duration-150";
}

function channelMotion(stage: Stage): string {
  if (stage === "uploaded") return "z-20 pointer-events-auto scale-100 opacity-100";
  if (stage === "youtube") return "z-0 pointer-events-none scale-75 opacity-0";
  return "z-0 pointer-events-none scale-95 opacity-0";
}

function YouTubePlayIcon({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 96 68" aria-hidden="true" className={className}>
      <rect width="96" height="68" rx="18" fill="#ff0033" />
      <polygon points="39,20 39,48 64,34" fill="#ffffff" />
    </svg>
  );
}

function YouTubeShortsIcon({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" className={className}>
      <path
        fill="#ff0033"
        d="M17.77 10.32c-.77-.32-1.2-.5-1.2-.5L18 9.06c1.84-.96 2.53-3.23 1.56-5.06s-3.24-2.53-5.07-1.56L6 6.94c-1.29.68-2.07 2.04-2 3.49.07 1.42.93 2.67 2.22 3.25.03.01 1.2.5 1.2.5L6 14.93c-1.83.97-2.53 3.24-1.56 5.07.97 1.83 3.24 2.53 5.07 1.56l8.5-4.5c1.29-.68 2.06-2.04 1.99-3.49-.07-1.42-.94-2.68-2.23-3.25z"
      />
      <polygon points="10,9 10,15 15,12" fill="#ffffff" />
    </svg>
  );
}

function MiniRadar() {
  return (
    <svg viewBox="0 0 48 48" aria-hidden="true" className="size-11 rounded border border-fg/20 bg-bg/80 p-1 backdrop-blur">
      <rect x="4" y="4" width="40" height="40" fill="none" stroke="rgb(255 255 255 / 0.14)" strokeWidth="1" />
      <path d="M12 12 H24 V24 H36 M12 32 H28 V38" fill="none" stroke="rgb(255 255 255 / 0.25)" strokeWidth="2" />
      <circle cx="15" cy="16" r="2.6" fill="#3c86f0" />
      <circle cx="22" cy="28" r="2.6" fill="#3c86f0" />
      <circle cx="34" cy="18" r="2.6" fill="#f0a03a" />
      <circle cx="31" cy="34" r="2.6" fill="#f0a03a" />
      <circle cx="26" cy="20" r="2.4" fill="#ff3b3b" className="hud-blink" />
    </svg>
  );
}

export default function HeroShowcase({ film, phones }: HeroShowcaseProps) {
  const rootRef = useRef<HTMLDivElement>(null);
  const [stage, setStage] = useState<Stage>("generate");
  const [cycle, setCycle] = useState(0);
  const [paused, setPaused] = useState(false);
  const [visible, setVisible] = useState(true);
  const [reducedMotion, setReducedMotion] = useState(false);

  useEffect(() => {
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    setReducedMotion(mq.matches);
    const onChange = (event: MediaQueryListEvent) => setReducedMotion(event.matches);
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, []);

  useEffect(() => {
    const node = rootRef.current;
    if (!node) return;
    const observer = new IntersectionObserver(
      ([entry]) => setVisible(entry?.isIntersecting ?? false),
      { threshold: 0.15 },
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (reducedMotion || paused || !visible) return;
    const timer = window.setTimeout(() => {
      setStage((prev) => NEXT_STAGE[prev]);
      setCycle((prev) => prev + 1);
    }, STAGE_MS[stage]);
    return () => window.clearTimeout(timer);
  }, [stage, cycle, paused, visible, reducedMotion]);

  const selectStep = (target: Stage) => {
    setStage(target);
    setCycle((prev) => prev + 1);
  };

  const activeStep = stepForStage(stage);
  const showGenerateLayer = stage === "generate" || stage === "morph";
  const isMorphing = stage === "morph";
  const animateBars = !reducedMotion && !paused;

  return (
    <div ref={rootRef} className="mx-auto w-full max-w-[34rem]">
      <div
        key={stage === "youtube" ? `stage-shake-${cycle}` : "stage-steady"}
        className={`relative min-h-[32.5rem] overflow-hidden sm:min-h-[35.5rem] ${
          stage === "youtube" && !reducedMotion ? "hero-anime-shake" : ""
        }`}
      >
        <div
          aria-hidden={!showGenerateLayer}
          className={`absolute inset-0 flex flex-col justify-center gap-2.5 transition-opacity duration-200 ${
            showGenerateLayer ? "z-20 pointer-events-auto opacity-100" : "z-0 pointer-events-none opacity-0"
          }`}
        >
          <div className={`transition-all ease-[cubic-bezier(0.22,1,0.36,1)] ${shortsMotion(stage)}`}>
            <div className="mb-1.5 flex items-center justify-between px-3 font-mono text-[10px] uppercase tracking-[0.18em] text-faint">
              <span className="flex items-center gap-1.5 text-brand">
                <span className="size-1.5 rotate-45 bg-brand" />
                Shorts 9:16
              </span>
              <span>Auto-Shorts · 3 clips</span>
            </div>
            <div className="mx-auto grid w-full max-w-[23.5rem] grid-cols-3 items-end gap-2.5 px-2 sm:max-w-[26.5rem] sm:gap-3.5">
              {phones.map((phone, i) => (
                <div key={phone.badge} aria-hidden={i === 1 ? undefined : true} className={FAN_SLOTS[i] ?? ""}>
                  <PhoneClip
                    film={film}
                    badge={phone.badge}
                    position={phone.position}
                    startAt={phone.startAt}
                    featured={i === 1}
                  />
                </div>
              ))}
            </div>
          </div>

          <div
            aria-hidden="true"
            className={`mx-auto flex items-center gap-2 font-mono text-[9px] uppercase tracking-[0.2em] text-faint transition-opacity duration-150 ${
              stage === "generate" ? "opacity-100" : "opacity-0"
            }`}
          >
            <span className="h-px w-8 bg-gradient-to-r from-transparent to-brand/70" />
            <span className="border border-brand/30 bg-surface/90 px-2 py-0.5 text-brand">Misma demo · 2 formatos</span>
            <span className="h-px w-8 bg-gradient-to-l from-transparent to-side-ct/70" />
          </div>

          <div className={`relative z-10 transition-all ease-[cubic-bezier(0.22,1,0.36,1)] ${wideMotion(stage)}`}>
            <div className="mb-1.5 flex items-center justify-between px-1 font-mono text-[10px] uppercase tracking-[0.18em] text-faint">
              <span className="flex items-center gap-1.5 text-side-ct">
                <span className="size-1.5 rotate-45 bg-side-ct" />
                Vídeo 16:9
              </span>
              <span>Demo completa · 1080p60</span>
            </div>
            <div className="hud-corners relative aspect-video w-full overflow-hidden border border-fg/25 bg-surface shadow-[0_0_38px_rgb(60_134_240/0.18)]">
              <FilmBackdrop film={film} priority={false} position="50% 45%" startAt={1.4} />
              <div aria-hidden="true" className="hud-scanlines absolute inset-0" />

              <div aria-hidden="true" className="absolute left-2.5 top-2.5 hidden sm:block">
                <MiniRadar />
              </div>

              <div
                aria-hidden="true"
                className="absolute inset-x-0 top-2.5 flex items-start justify-between px-2.5 font-mono text-[10px] uppercase tracking-wider text-fg sm:justify-center"
              >
                <span className="flex items-center gap-1.5 border border-fg/20 bg-bg/85 px-2.5 py-1 backdrop-blur">
                  <span className="font-bold text-side-ct">CT 13</span>
                  <span className="text-faint">|</span>
                  <span className="text-fg">01:14</span>
                  <span className="text-faint">|</span>
                  <span className="font-bold text-side-t">11 T</span>
                </span>
                <span className="flex items-center gap-1.5 bg-bg/80 px-2 py-1 text-[9px] sm:absolute sm:right-2.5">
                  <span className="hud-blink size-1.5 rounded-full bg-rec" />
                  16:9 · POV
                </span>
              </div>

              <div
                aria-hidden="true"
                className="absolute right-2.5 top-10 hidden items-center gap-1.5 border border-side-t/40 bg-bg/85 px-2 py-0.5 font-mono text-[9px] uppercase backdrop-blur sm:flex"
              >
                <span className="font-bold text-side-ct">KSCERATO</span>
                <span className="text-brand">HS</span>
                <span className="text-side-t">donk</span>
              </div>

              <div aria-hidden="true" className="absolute inset-x-0 bottom-0 bg-bg/88 px-3 py-2 backdrop-blur">
                <div className="flex items-center justify-between font-mono text-[9px] uppercase tracking-wider text-muted">
                  <span className="text-brand">Render 9:16 + 16:9</span>
                  <span>Mirage · 18:42</span>
                </div>
                <div className="relative mt-1.5 h-1.5 overflow-hidden bg-line">
                  <span
                    key={`render-bar-${cycle}`}
                    className={
                      stage === "generate" && animateBars
                        ? "hero-phase-bar block h-full w-full bg-gradient-to-r from-side-ct via-brand to-side-t"
                        : "block h-full w-full bg-gradient-to-r from-side-ct via-brand to-side-t"
                    }
                    style={{ animationDuration: `${STAGE_MS.generate}ms` }}
                  />
                </div>
              </div>
            </div>
          </div>
        </div>

        {isMorphing && !reducedMotion ? (
          <div aria-hidden="true" className="pointer-events-none absolute inset-0 z-30 flex items-center justify-center">
            <span className="hero-anime-flash absolute inset-0 bg-[radial-gradient(circle,rgb(255_255_255/0.85)_0%,rgb(255_0_51/0.45)_38%,rgb(34_224_124/0.15)_65%,transparent_80%)]" />
            <span className="hero-anime-slash absolute h-5 w-[140%] bg-gradient-to-r from-brand via-fg to-[#ff0033] shadow-[0_0_40px_#ff0033,0_0_24px_#22e07c]" />
            <span
              className="hero-anime-slash absolute h-1.5 w-[145%] bg-fg shadow-[0_0_18px_#ffffff]"
              style={{ animationDelay: "35ms" }}
            />
          </div>
        ) : null}

        <div
          aria-hidden={stage !== "youtube"}
          className={`absolute inset-0 flex flex-col items-center justify-center transition-all ease-[cubic-bezier(0.22,1,0.36,1)] ${youtubeMotion(stage)}`}
        >
          {stage === "youtube" && !reducedMotion ? (
            <div aria-hidden="true" className="hero-anime-rays pointer-events-none absolute inset-[-20%]" />
          ) : null}

          <div className="relative flex flex-col items-center justify-center">
            <div
              aria-hidden="true"
              className="pointer-events-none absolute size-72 rounded-full bg-[radial-gradient(circle,rgb(255_0_51/0.35)_0%,rgb(34_224_124/0.12)_50%,transparent_72%)]"
            />
            {stage === "youtube" && !reducedMotion ? (
              <>
                <span
                  aria-hidden="true"
                  className="hero-yt-ring pointer-events-none absolute size-36 rounded-full border-2 border-[#ff0033]/85"
                />
                <span
                  aria-hidden="true"
                  className="hero-yt-ring pointer-events-none absolute size-36 rounded-full border border-brand/70"
                  style={{ animationDelay: "320ms" }}
                />
                {SPARK_ANGLES.map((deg) => (
                  <span
                    key={`spark-${deg}-${cycle}`}
                    aria-hidden="true"
                    className="pointer-events-none absolute flex items-center justify-center"
                    style={{ transform: `rotate(${deg}deg)` }}
                  >
                    <span className="hero-anime-spark h-1 w-10 rounded-full bg-gradient-to-r from-fg via-brand to-[#ff0033] shadow-[0_0_12px_#ff0033]" />
                  </span>
                ))}
              </>
            ) : null}

            <div
              key={`yt-badge-${cycle}`}
              className={`relative flex h-24 w-36 items-center justify-center rounded-[1.6rem] bg-[#ff0033] shadow-[0_0_70px_rgb(255_0_51/0.6)] ${
                stage === "youtube" ? "hero-anime-slam" : ""
              }`}
            >
              <svg viewBox="0 0 64 64" aria-hidden="true" className="size-12">
                <polygon points="22,14 22,50 52,32" fill="#ffffff" />
              </svg>
            </div>

            <div
              key={`yt-meta-${cycle}`}
              className={`relative mt-6 text-center ${stage === "youtube" ? "hero-card-in" : ""}`}
            >
              <p className="hud-glitch font-display text-3xl font-black uppercase italic tracking-[0.06em] text-fg sm:text-4xl">
                Subiendo a YouTube
              </p>
              <p className="mt-1 font-mono text-[11px] uppercase tracking-[0.18em] text-muted">
                3 Shorts 9:16 + 1 vídeo largo 16:9
              </p>

              <div className="mt-4 flex flex-wrap justify-center gap-1.5">
                {UPLOAD_ITEMS.map((item, i) => (
                  <span
                    key={`chip-${item}-${cycle}`}
                    className={`hud-cut inline-flex items-center gap-1 border border-brand/50 bg-brand/15 px-2.5 py-0.5 font-mono text-[9px] font-bold uppercase tracking-wider text-brand ${
                      stage === "youtube" ? "hero-chip-in" : ""
                    }`}
                    style={{ animationDelay: `${120 + i * 110}ms` }}
                  >
                    <span>✓</span>
                    <span>{item}</span>
                  </span>
                ))}
              </div>

              <div className="mx-auto mt-4 h-1.5 w-56 overflow-hidden bg-line">
                <span
                  key={`yt-bar-${cycle}`}
                  className={
                    stage === "youtube" && animateBars
                      ? "hero-phase-bar block h-full w-full bg-gradient-to-r from-[#ff0033] via-side-t to-brand"
                      : "block h-full w-full bg-gradient-to-r from-[#ff0033] to-brand"
                  }
                  style={{ animationDuration: `${STAGE_MS.youtube}ms` }}
                />
              </div>
            </div>
          </div>
        </div>

        <div
          aria-hidden={stage !== "uploaded"}
          className={`absolute inset-0 flex items-center transition-all duration-700 ease-[cubic-bezier(0.22,1,0.36,1)] ${channelMotion(stage)}`}
        >
          <div className="hud-corners w-full border border-line-strong/80 bg-[#0d0d0d]/95 p-3.5 shadow-[0_0_60px_rgb(255_0_51/0.15)] backdrop-blur sm:p-4">
            <div className="flex items-center justify-between gap-2 border-b border-line pb-3">
              <div className="flex items-center gap-2.5">
                <img
                  src="/brand/cliphub-icon.jpg"
                  alt="Avatar del canal de YouTube de CS2"
                  className="size-8 rounded-full border border-brand/50 object-cover"
                />
                <div className="leading-tight">
                  <div className="flex items-center gap-1.5">
                    <span className="font-display text-sm font-black uppercase tracking-[0.08em] text-fg">Tu canal CS2</span>
                    <YouTubePlayIcon className="h-3.5 w-5 shrink-0" />
                  </div>
                  <p className="font-mono text-[9px] text-faint">@tucanal · 14,2 mil suscriptores</p>
                </div>
              </div>
              <span
                key={`toast-${cycle}`}
                className={`inline-flex items-center gap-1.5 border border-brand/50 bg-brand/15 px-2 py-1 font-mono text-[9px] font-bold uppercase tracking-wider text-brand ${
                  stage === "uploaded" ? "hero-chip-in" : ""
                }`}
              >
                <span className="size-1.5 rounded-full bg-brand" />
                4 publicados
              </span>
            </div>

            <div
              key={`yt-long-${cycle}`}
              className={`relative mt-3 grid grid-cols-[1.15fr_1fr] items-center gap-3 overflow-hidden border border-line bg-surface/95 p-2 ${
                stage === "uploaded" ? "hero-card-in" : ""
              }`}
              style={{ animationDelay: "60ms" }}
            >
              <span
                aria-hidden="true"
                className="hero-shimmer pointer-events-none absolute inset-y-0 left-0 w-1/3 bg-gradient-to-r from-transparent via-fg/5 to-transparent"
              />
              <div className="relative aspect-video overflow-hidden bg-bg">
                <img
                  src={`${film.src}.webp`}
                  alt="Miniatura del vídeo largo 16:9 de CS2 subido a YouTube"
                  className="size-full object-cover"
                />
                <span
                  aria-hidden="true"
                  className="absolute left-1.5 top-1.5 bg-[#ff0033] px-1.5 py-0.5 font-mono text-[8px] font-bold uppercase text-fg"
                >
                  Nuevo
                </span>
                <span
                  aria-hidden="true"
                  className="absolute bottom-1.5 right-1.5 bg-bg/90 px-1.5 py-0.5 font-mono text-[9px] font-semibold text-fg"
                >
                  18:42
                </span>
                <span aria-hidden="true" className="absolute inset-x-0 bottom-0 h-0.5 bg-[#ff0033]" />
              </div>
              <div className="min-w-0 pr-1">
                <span className="inline-block font-mono text-[9px] uppercase tracking-wider text-side-ct">
                  Vídeo largo · 16:9
                </span>
                <p className="mt-0.5 font-display text-sm font-black uppercase italic leading-tight text-fg sm:text-base">
                  Mirage 13-11 · POV partido completo
                </p>
                <p className="mt-1.5 font-mono text-[10px] text-muted">Publicado hace 1 min</p>
                <p className="font-mono text-[10px] text-faint">1,4 mil visualizaciones</p>
              </div>
            </div>

            <div className="mt-3.5">
              <div className="mb-2 flex items-center justify-between">
                <span className="flex items-center gap-1.5 font-display text-xs font-extrabold uppercase tracking-[0.14em] text-fg">
                  <YouTubeShortsIcon className="size-4" />
                  Shorts
                </span>
                <span className="font-mono text-[10px] uppercase tracking-wider text-faint">3 clips · 9:16</span>
              </div>
              <div className="grid grid-cols-3 gap-2.5">
                {phones.map((phone, i) => {
                  const highlight = i === 1;
                  return (
                    <div
                      key={`yt-short-${phone.badge}-${cycle}`}
                      className={`overflow-hidden border bg-surface ${
                        highlight ? "border-brand/60 shadow-[0_0_24px_rgb(34_224_124/0.18)]" : "border-line"
                      } ${stage === "uploaded" ? "hero-card-in" : ""}`}
                      style={{ animationDelay: `${160 + i * 95}ms` }}
                    >
                      <div className="relative aspect-[9/16] overflow-hidden bg-bg">
                        <img
                          src={`${film.src}.webp`}
                          alt={`Short 9:16 ${phone.badge} publicado en YouTube`}
                          className="size-full object-cover"
                          style={{ objectPosition: phone.position }}
                        />
                        <div
                          aria-hidden="true"
                          className="absolute inset-0 bg-gradient-to-t from-bg/95 via-bg/20 to-transparent"
                        />
                        <span
                          aria-hidden="true"
                          className="absolute right-1.5 top-1.5 flex size-4 items-center justify-center rounded-full bg-brand text-[9px] font-black text-bg"
                        >
                          ✓
                        </span>
                        <div className="absolute inset-x-1.5 bottom-1.5">
                          <p className="truncate font-display text-[11px] font-black uppercase italic leading-none text-fg sm:text-xs">
                            {phone.badge}
                          </p>
                          <p className="mt-1 font-mono text-[9px] text-muted">{SHORT_VIEWS[i] ?? "15 mil"} vistas</p>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        </div>
      </div>

      <div className="mt-4 flex items-stretch gap-2">
        <div className="grid flex-1 grid-cols-3 gap-2">
          {STEPS.map((item) => {
            const active = activeStep === item.index;
            return (
              <button
                key={item.code}
                type="button"
                onClick={() => selectStep(item.stage)}
                aria-pressed={active}
                className={`group relative overflow-hidden border px-2.5 py-2 text-left transition-colors ${
                  active
                    ? "border-brand/70 bg-surface text-fg"
                    : "border-line bg-bg/60 text-faint hover:border-line-strong hover:text-muted"
                }`}
              >
                <span className="block font-mono text-[9px] uppercase tracking-wider text-brand">{item.code}</span>
                <span className="block truncate font-display text-xs font-bold uppercase tracking-[0.08em]">
                  {item.label}
                </span>
                {active ? (
                  <span
                    key={`step-bar-${item.index}-${cycle}`}
                    aria-hidden="true"
                    className={
                      animateBars
                        ? "hero-phase-bar absolute inset-x-0 bottom-0 h-0.5 bg-brand"
                        : "absolute inset-x-0 bottom-0 h-0.5 bg-brand"
                    }
                    style={{ animationDuration: `${item.ms}ms` }}
                  />
                ) : null}
              </button>
            );
          })}
        </div>
        <button
          type="button"
          onClick={() => setPaused((prev) => !prev)}
          aria-label={paused ? "Reanudar animación" : "Pausar animación"}
          title={paused ? "Reanudar" : "Pausar"}
          className="flex w-10 shrink-0 items-center justify-center border border-line bg-bg/60 font-mono text-xs text-muted transition-colors hover:border-brand/70 hover:text-brand"
        >
          {paused ? "▶" : "❚❚"}
        </button>
      </div>
    </div>
  );
}
