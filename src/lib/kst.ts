// 서비스의 날짜·시각 기준은 KST 다. 보는 사람의 기기 시간대와 무관하게 KST 날짜를 구한다.
export function kstDateParts(now: Date = new Date()): { year: number; month: number; day: number } {
  const kst = new Date(now.getTime() + 9 * 60 * 60 * 1000);
  return { year: kst.getUTCFullYear(), month: kst.getUTCMonth() + 1, day: kst.getUTCDate() };
}

// 서버(Spring LocalDateTime, JVM 시간대 Asia/Seoul)는 "2026-07-19T20:48:48.035589" 처럼 시간대 없이 KST 시각을 보낸다.
// 시간대 표기가 없을 때만 +09:00 을 붙인다(이미 Z·±hh:mm 가 있거나 형식이 다르면 그대로).
export function withKstOffset(value: string): string {
  return /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?$/.test(value) ? `${value}+09:00` : value;
}
