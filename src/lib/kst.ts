// 서비스의 날짜·시각 기준은 KST 다. 보는 사람의 기기 시간대와 무관하게 KST 날짜를 구한다.
export function kstDateParts(now: Date = new Date()): { year: number; month: number; day: number } {
  const kst = new Date(now.getTime() + 9 * 60 * 60 * 1000);
  return { year: kst.getUTCFullYear(), month: kst.getUTCMonth() + 1, day: kst.getUTCDate() };
}
