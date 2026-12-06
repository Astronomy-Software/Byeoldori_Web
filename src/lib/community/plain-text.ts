// 글 content(Lexical JSON 또는 평문)에서 검색 결과용 평문을 뽑는다. Lexical 패키지는 import 하지 않는다.
function collect(node: unknown, out: string[]): void {
  if (node == null || typeof node !== "object") return;
  const n = node as { text?: unknown; type?: unknown; children?: unknown };
  if (typeof n.text === "string") {
    out.push(n.text);
    return;
  }
  if (Array.isArray(n.children)) {
    for (const c of n.children) collect(c, out);
    // 문단·줄 단위 노드 사이는 공백으로 나눈다.
    if (n.type !== "root") out.push(" ");
  }
}

export function contentPlainText(content: string | null | undefined): string {
  const raw = content ?? "";
  let parts: string[] = [];
  let isLexical = false;
  try {
    const root = (JSON.parse(raw) as { root?: unknown })?.root;
    if (root && typeof root === "object") {
      isLexical = true;
      collect(root, parts);
    }
  } catch {
    // 평문
  }
  if (!isLexical) parts = [raw];
  return parts.join("").replace(/\s+/g, " ").trim();
}

export function descriptionFromContent(content: string | null | undefined, fallback: string, max = 160): string {
  const text = contentPlainText(content);
  return text ? text.slice(0, max) : fallback;
}
