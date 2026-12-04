import FilmBackdrop from "@/components/film";
import type { Film } from "@/lib/content";

interface PhoneProps {
  film: Film;
  badge: string;
  position: string;
  startAt: number;
  featured: boolean;
}

export function PhoneClip({ film, badge, position, startAt, featured }: PhoneProps) {
  return (
    <div className="relative aspect-[9/16] w-full overflow-hidden rounded-[1.15rem] border-2 border-fg/25 bg-surface shadow-[0_0_32px_rgb(34_224_124/0.18)]">
      <FilmBackdrop film={film} priority={featured} position={position} startAt={startAt} />
      <div aria-hidden="true" className="hud-scanlines absolute inset-0" />
      <div aria-hidden="true" className="absolute inset-x-0 top-0 flex items-center justify-between p-2 font-mono text-[8px] uppercase tracking-wider text-fg sm:p-2.5 sm:text-[9px]">
        <span className="flex items-center gap-1">
          <span className="hud-blink size-1.5 rounded-full bg-rec" />
          Rec
        </span>
        <span>9:16</span>
      </div>
      <div aria-hidden="true" className="absolute inset-x-1.5 top-[38%] flex justify-center">
        <span className="hud-cut -skew-x-12 bg-brand whitespace-nowrap px-1.5 py-0.5 font-display text-[9px] font-black uppercase italic tracking-[0.08em] text-bg sm:px-2 sm:text-xs">
          {badge}
        </span>
      </div>
    </div>
  );
}

export function Ticker({ items }: { items: readonly string[] }) {
  const loop = [...items, ...items];
  return (
    <div aria-hidden="true" className="overflow-hidden border-y border-line bg-surface py-3">
      <ul className="hud-ticker flex w-max gap-10 whitespace-nowrap font-display text-sm font-extrabold uppercase italic tracking-[0.2em]">
        {loop.map((item, i) => (
          <li key={`${item}-${i}`} className="flex items-center gap-10">
            <span className={i % 2 === 0 ? "text-fg" : "text-brand"}>{item}</span>
            <span className="size-1.5 rotate-45 bg-side-t" />
          </li>
        ))}
      </ul>
    </div>
  );
}
