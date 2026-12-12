export const moments = [
  { id: "canal", src: "anubis", start: 0, es: "Canal", en: "Canal" },
  { id: "tunnel", src: "anubis", start: 16, es: "Túnel", en: "Tunnel" },
  { id: "mirage", src: "vertical", start: 0, es: "Mirage", en: "Mirage" },
];

export const looks = [
  { id: "mint", name: "Pulse", color: "#43f49b" },
  { id: "ice", name: "Ice", color: "#92caff" },
  { id: "clean", name: "Clean", color: "#efefef" },
];

export type Look = (typeof looks)[number];

export function exampleSelection(search: string) {
  const params = new URLSearchParams(search);
  return {
    moment: moments.find((item) => item.id === params.get("clip")) ?? moments[0],
    look: looks.find((item) => item.id === params.get("style")) ?? looks[0],
  };
}

export function clipRange(total: number, start: number) {
  const duration = Math.min(total, 8);
  const from = Math.max(0, Math.min(start, total - duration));
  return { from, duration, end: from + duration };
}

type Budget = { count: number; before: number; after: number; rate: number };

export function monthlyBudget({ count, before, after, rate }: Budget) {
  const hours = count * (before - after) / 60;
  return { hours, value: hours * rate };
}
