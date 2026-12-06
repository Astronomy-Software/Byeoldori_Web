// 글 content(Lexical JSON 또는 평문)에서 평문을 뽑는다. Lexical 패키지는 import 하지 않는다.
// 인라인 노드(링크 등)는 앞뒤 글자와 붙이고, 블록(문단·목록 항목 등) 경계는 문단 구분으로 쓴다.
const INLINE = new Set(["link", "autolink", "mark", "overflow", "hashtag"]);

function collectBlocks(root: unknown): string[] {
  const blocks: string[] = [];
  let cur = "";
  const flush = () => {
    const text = cur.replace(/[ \t\r\f\v]+/g, " ").replace(/ ?\n ?/g, "\n").trim();
    if (text) blocks.push(text);
    cur = "";
  };
  const walk = (node: unknown): void => {
    if (node == null || typeof node !== "object") return;
    const n = node as { text?: unknown; type?: unknown; children?: unknown };
    if (typeof n.text === "string") {
      cur += n.text;
      return;
    }
    if (n.type === "linebreak") {
      cur += "\n";
      return;
    }
    if (n.type === "tab") {
      cur += " ";
      return;
    }
    if (!Array.isArray(n.children)) return;
    const block = n.type !== "root" && !INLINE.has(String(n.type));
    if (block) flush();
    for (const c of n.children) walk(c);
    if (block) flush();
  };
  walk(root);
  flush();
  return blocks;
}

// 문단 배열. 문단 안 줄바꿈은 \n 으로 남긴다(whitespace-pre-wrap 으로 보여 줄 수 있게).
export function contentParagraphs(content: string | null | undefined): string[] {
  const raw = content ?? "";
  try {
    const root = (JSON.parse(raw) as { root?: unknown })?.root;
    if (root && typeof root === "object") return collectBlocks(root);
  } catch {
    // 평문
  }
  return raw.split(/\n+/).map((l) => l.replace(/[ \t]+/g, " ").trim()).filter(Boolean);
}

export function contentPlainText(content: string | null | undefined): string {
  return contentParagraphs(content).join(" ").replace(/\s+/g, " ").trim();
}

export function descriptionFromContent(content: string | null | undefined, fallback: string, max = 160): string {
  const text = contentPlainText(content);
  return text ? text.slice(0, max) : fallback;
}
