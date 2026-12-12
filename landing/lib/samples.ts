export const limits = [3, 5, 8, 10];
export const levels = [0.7, 0.6, 0.5];

type Source = { width: number; height: number };

export function cropWindow({ width: sourceWidth, height: sourceHeight }: Source, offset: number) {
  const width = Math.min(sourceWidth, sourceHeight * 9 / 16);
  const x = (sourceWidth - width) * Math.max(0, Math.min(100, offset)) / 100;
  return { x, width };
}

export const plays = [
  { round: 8, score: 0.84, title: "Triple", time: "11:07" },
  { round: 14, score: 0.76, title: "Clutch 1v2", time: "21:32" },
  { round: 19, score: 0.68, title: "2K · HS", time: "29:15" },
  { round: 6, score: 0.58, title: "2K", time: "08:37" },
  { round: 2, score: 0.57, title: "2K", time: "03:06" },
  { round: 17, score: 0.56, title: "2K", time: "26:52" },
  { round: 16, score: 0.55, title: "2K", time: "25:27" },
  { round: 4, score: 0.542, title: "2K", time: "05:53" },
  { round: 10, score: 0.54, title: "2K · HS", time: "15:59" },
  { round: 11, score: 0.53, title: "2K", time: "17:09" },
];
export function pick(level: number, limit: number) {
  return plays.filter((p) => p.score >= level).slice(0, limit);
}
