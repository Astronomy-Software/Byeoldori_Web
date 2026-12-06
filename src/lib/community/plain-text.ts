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

// 꾸밈 기호(■ □ ● ◆ ▶ ※ ★ ☆ 등)와 문단 앞 글머리표·번호(-, •, 1., 1), ①).
const DECORATION_CHARS = "■□●○◆◇▶▷►※★☆▪▫◎◈";
const DECORATION = new RegExp(`[${DECORATION_CHARS}]`, "g");
const DECORATED_START = new RegExp(`^\\s*[${DECORATION_CHARS}]`);
const LEADING_BULLET = /^(?:[-–—*•·◦‣]+\s*|\(?\d{1,2}[.)](?=\s)\s*|[①-⑳]\s*)/;
const SENTENCE_END = /[.!?。！？]/;
// 기호로 시작하는 짧은 문단(예: "■ 이런 걸 배워요")은 소제목으로 보고 설명에서 뺀다(본문이 없으면 소제목이라도 쓴다).
const HEADING_MAX = 20;

function descriptionParagraphs(content: string | null | undefined): string[] {
  const body: string[] = [];
  const headings: string[] = [];
  for (const raw of contentParagraphs(content)) {
    const text = raw
      .split("\n")
      .map((line) => line.replace(DECORATION, " ").replace(/\s+/g, " ").trim().replace(LEADING_BULLET, "").trim())
      .filter(Boolean)
      .join(" ");
    if (!text) continue;
    const heading =
      DECORATED_START.test(raw) && text.length <= HEADING_MAX && !SENTENCE_END.test(text.slice(-1));
    (heading ? headings : body).push(text);
  }
  return body.length > 0 ? body : headings;
}

// 문장 경계(문장부호 뒤 공백·끝)에서 자르고, 너무 짧아지면 낱말 경계에서 잘라 … 을 붙인다.
export function truncateDescription(text: string, max = 160): string {
  if (text.length <= max) return text;
  const minSentence = Math.floor(max / 3);
  let cut = -1;
  for (let i = max - 1; i >= minSentence - 1; i--) {
    if (SENTENCE_END.test(text[i]) && (i + 1 >= text.length || /\s/.test(text[i + 1]))) {
      cut = i + 1;
      break;
    }
  }
  if (cut > 0) return text.slice(0, cut);
  const head = text.slice(0, max - 1);
  const space = head.lastIndexOf(" ");
  const word = space >= max / 2 ? head.slice(0, space) : head;
  return `${word.replace(/[\s,·:;—–-]+$/, "")}…`;
}

export function descriptionFromContent(content: string | null | undefined, fallback: string, max = 160): string {
  const text = descriptionParagraphs(content).join(" ").replace(/\s+/g, " ").trim();
  return text ? truncateDescription(text, max) : fallback;
}
