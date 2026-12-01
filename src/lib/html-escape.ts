// HTML 문자열에 값을 끼워 넣을 때 쓰는 이스케이프. 지도 마커처럼 문자열 HTML 을 넘겨야 하는 곳에서만 쓴다.
export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}
