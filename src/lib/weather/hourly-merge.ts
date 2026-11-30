// 시간별 예보 한 칸. 초단기(1시간 강수량)와 단기(강수확률)를 한 줄로 이어 보여 준다.
export type HourlyItem = {
  tmef: string;
  sky: number | null;
  pty: number | null;
  temp: number | null;
  pop: number | null; // 강수확률(%) — 단기예보에만 있다
  rainMm: number | null; // 1시간 강수량(mm) — 초단기예보
  suit: number;
};

type UltraLike = {
  tmef: string;
  sky: number | null;
  pty: number | null;
  t1h: number | null;
  rn1: number | null;
  suitability: number;
};

type ShortLike = {
  tmef: string;
  sky: number | null;
  pty: number | null;
  tmp: number | null;
  pop: number | null;
  suitability: number;
};

// 지금 시각이 속한 정시(KST)를 tmef(YYYYMMDDHHmm) 로. 기상청 시각은 KST 라 보는 사람의 시간대와 무관하게 맞춘다.
export function currentHourTmefKst(now: Date = new Date()): string {
  const kst = new Date(now.getTime() + 9 * 60 * 60 * 1000);
  const p = (n: number) => String(n).padStart(2, "0");
  return `${kst.getUTCFullYear()}${p(kst.getUTCMonth() + 1)}${p(kst.getUTCDate())}${p(kst.getUTCHours())}00`;
}

// 초단기를 우선 쓰고, 초단기에 없는 시각은 단기로 채운다.
// 예전에는 "초단기 마지막 시각 이후의 단기"만 붙여서, 초단기가 중간 시각을 빠뜨리면(기상청 응답 지연) 그 시각이 화면에서 비었다.
// 이미 지난 시각(현재 정시 이전)은 버리고 시각순으로 정렬한다.
export function mergeHourlyForecast(
  ultra: readonly UltraLike[],
  short: readonly ShortLike[],
  nowHourTmef: string,
): HourlyItem[] {
  const byTmef = new Map<string, HourlyItem>();
  for (const s of short) {
    if (s.tmef < nowHourTmef) continue;
    byTmef.set(s.tmef, { tmef: s.tmef, sky: s.sky, pty: s.pty, temp: s.tmp, pop: s.pop, rainMm: null, suit: s.suitability });
  }
  for (const u of ultra) {
    if (u.tmef < nowHourTmef) continue;
    byTmef.set(u.tmef, { tmef: u.tmef, sky: u.sky, pty: u.pty, temp: u.t1h, pop: null, rainMm: u.rn1, suit: u.suitability });
  }
  return [...byTmef.values()].sort((a, b) => (a.tmef < b.tmef ? -1 : a.tmef > b.tmef ? 1 : 0));
}
