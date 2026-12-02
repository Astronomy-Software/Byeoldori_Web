// 시간별 예보 한 칸. 초단기(1시간 강수량)와 단기(강수확률)를 한 줄로 이어 보여 준다.
export type HourlyItem = {
  tmef: string;
  sky: number | null;
  pty: number | null;
  temp: number | null;
  pop: number | null; // 강수확률(%) — 단기예보에만 있다
  rainMm: number | null; // 1시간 강수량(mm) — 초단기예보
  suit: number;
  source: "ultra" | "short";
  tmfc: string | null; // 이 값을 받은 발표시각(YYYYMMDDHHmm). 서버가 보내지 않으면 null
};

type UltraLike = {
  tmef: string;
  sky: number | null;
  pty: number | null;
  t1h: number | null;
  rn1: number | null;
  suitability: number;
  tmfc?: string | null;
};

type ShortLike = {
  tmef: string;
  sky: number | null;
  pty: number | null;
  tmp: number | null;
  pop: number | null;
  suitability: number;
  tmfc?: string | null;
};

const p2 = (n: number) => String(n).padStart(2, "0");

// 지금 시각(KST)을 YYYYMMDDHHmm 로. 기상청 시각은 KST 라 보는 사람의 시간대와 무관하게 맞춘다.
function nowTmefKst(now: Date): string {
  const kst = new Date(now.getTime() + 9 * 60 * 60 * 1000);
  return `${kst.getUTCFullYear()}${p2(kst.getUTCMonth() + 1)}${p2(kst.getUTCDate())}${p2(kst.getUTCHours())}${p2(kst.getUTCMinutes())}`;
}

// 지금 시각이 속한 정시(KST)를 tmef(YYYYMMDDHHmm) 로.
export function currentHourTmefKst(now: Date = new Date()): string {
  return `${nowTmefKst(now).slice(0, 10)}00`;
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
    byTmef.set(s.tmef, {
      tmef: s.tmef, sky: s.sky, pty: s.pty, temp: s.tmp, pop: s.pop, rainMm: null, suit: s.suitability,
      source: "short", tmfc: s.tmfc ?? null,
    });
  }
  for (const u of ultra) {
    if (u.tmef < nowHourTmef) continue;
    byTmef.set(u.tmef, {
      tmef: u.tmef, sky: u.sky, pty: u.pty, temp: u.t1h, pop: null, rainMm: u.rn1, suit: u.suitability,
      source: "ultra", tmfc: u.tmfc ?? null,
    });
  }
  return [...byTmef.values()].sort((a, b) => (a.tmef < b.tmef ? -1 : a.tmef > b.tmef ? 1 : 0));
}

// YYYYMMDDHHmm(KST) → 그 시각의 epoch ms. 형식이 다르면 null
function tmefToMs(t: string): number | null {
  if (!/^\d{12}$/.test(t)) return null;
  const ms = Date.UTC(+t.slice(0, 4), +t.slice(4, 6) - 1, +t.slice(6, 8), +t.slice(8, 10), +t.slice(10, 12)) - 9 * 60 * 60 * 1000;
  return Number.isNaN(ms) ? null : ms;
}

// 정상이면 이 시간 안의 발표를 쓰고 있어야 한다. 초단기는 매시 30분 발표가 45분쯤, 단기는 3시간마다 발표가 10분쯤 뒤에 나온다.
const FRESH_LIMIT_MS = { ultra: 2 * 60 * 60 * 1000, short: 4 * 60 * 60 * 1000 } as const;

// 보여 주는 칸 중 오래된 발표 값을 쓰는 칸이 있으면 그중 가장 오래된 발표시각을, 없으면 null.
// 발표시각을 모르는 칸(예전 서버)은 판단하지 않는다.
export function oldestStaleIssue(items: readonly HourlyItem[], now: Date = new Date()): string | null {
  let oldest: string | null = null;
  for (const it of items) {
    if (!it.tmfc) continue;
    const issued = tmefToMs(it.tmfc);
    if (issued === null) continue;
    if (now.getTime() - issued <= FRESH_LIMIT_MS[it.source]) continue;
    if (oldest === null || it.tmfc < oldest) oldest = it.tmfc;
  }
  return oldest;
}

// YYYYMMDDHHmm → "12/2 08:00"
export function formatIssue(tmfc: string): string {
  return `${+tmfc.slice(4, 6)}/${+tmfc.slice(6, 8)} ${tmfc.slice(8, 10)}:${tmfc.slice(10, 12)}`;
}
