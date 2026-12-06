// 서버 컴포넌트(Cloudflare Worker)에서 로그인 없이 공개 GET을 부르는 함수 모음.
// 쿠키·인증 헤더는 보내지 않고, 실패는 null/[]로 돌려 페이지가 404·빈 목록으로 처리하게 한다.
import type {
  ObservationSite,
  ObservationSiteDetail,
  PostDetailResponse,
  PostSummary,
} from "@/types/api";

const DEFAULT_ORIGIN = "https://api.byeoldori.com";
// 테스트에서만 줄여 쓴다. 운영 기본값은 8초.
export const publicFetchSettings = { timeoutMs: 8000 };
const REVALIDATE_SECONDS = 600;
const SITES_PAGE_SIZE = 100;
const POSTS_PAGE_SIZE = 100;
// 서버가 비정상 totalPages를 줄 때만 걸리는 방어선. 현실적인 데이터보다 훨씬 크게 잡는다.
const SAFETY_MAX_PAGES = 1000;

export function publicApiOrigin(): string {
  const raw = process.env.API_ORIGIN?.trim().replace(/\/+$/, "");
  return raw || DEFAULT_ORIGIN;
}

// {success,message,data} 래퍼면 data를, 아니면 본문 그대로 돌려준다.
function unwrap(body: unknown): unknown {
  if (
    body &&
    typeof body === "object" &&
    "success" in body &&
    "data" in body
  ) {
    return (body as { data: unknown }).data;
  }
  return body;
}

type FetchResult =
  | { kind: "ok"; data: unknown }
  | { kind: "not-found" }
  | { kind: "error" };

// 404(확정된 '없음')와 그 밖의 실패(5xx·타임아웃·네트워크 오류)를 구분한다.
async function fetchPublicResult(
  path: string,
  revalidateSeconds = REVALIDATE_SECONDS,
): Promise<FetchResult> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), publicFetchSettings.timeoutMs);
  try {
    const res = await fetch(`${publicApiOrigin()}/${path}`, {
      signal: controller.signal,
      next: { revalidate: revalidateSeconds },
    } as RequestInit);
    if (res.status === 404) return { kind: "not-found" };
    if (!res.ok) return { kind: "error" };
    const data = unwrap(await res.json());
    return data == null ? { kind: "error" } : { kind: "ok", data };
  } catch {
    return { kind: "error" };
  } finally {
    clearTimeout(timer);
  }
}

async function fetchPublic(
  path: string,
  revalidateSeconds = REVALIDATE_SECONDS,
): Promise<unknown | null> {
  const r = await fetchPublicResult(path, revalidateSeconds);
  return r.kind === "ok" ? r.data : null;
}

interface PageBody<T> {
  content: T[];
  totalPages?: number;
}

function asPage<T>(v: unknown): PageBody<T> | null {
  if (v && typeof v === "object" && Array.isArray((v as PageBody<T>).content)) {
    return v as PageBody<T>;
  }
  return null;
}

// 0페이지부터 마지막(또는 maxPages)까지 받는다. 한 번이라도 실패하면 null.
async function collectPublicPages<T>(
  pathFor: (page: number) => string,
  maxPages: number,
  warnAtCap = false,
  revalidateSeconds = REVALIDATE_SECONDS,
): Promise<T[] | null> {
  const items: T[] = [];
  for (let page = 0; page < maxPages; page++) {
    const body = asPage<T>(await fetchPublic(pathFor(page), revalidateSeconds));
    if (!body) return null;
    items.push(...body.content);
    if (body.content.length === 0 || page >= (body.totalPages ?? 0) - 1) {
      return items;
    }
  }
  if (warnAtCap) {
    console.warn(`공개 API 페이지 수집이 안전 상한(${maxPages}쪽)에서 끊김`);
  }
  return items;
}

export async function getPublicSite(
  id: number,
): Promise<ObservationSiteDetail | null> {
  return (await fetchPublic(`observationsites/${id}`)) as ObservationSiteDetail | null;
}

function looksLikeSite(v: unknown): v is ObservationSiteDetail {
  if (!v || typeof v !== "object" || Array.isArray(v)) return false;
  const o = v as Record<string, unknown>;
  return (
    typeof o.id === "number" && Number.isFinite(o.id) &&
    typeof o.name === "string" && o.name.trim() !== "" &&
    typeof o.latitude === "number" && Number.isFinite(o.latitude) &&
    typeof o.longitude === "number" && Number.isFinite(o.longitude)
  );
}

export type PublicSiteResult =
  | { kind: "found"; site: ObservationSiteDetail }
  | { kind: "not-found" }
  | { kind: "error" };

export async function getPublicSiteResult(id: number): Promise<PublicSiteResult> {
  const r = await fetchPublicResult(`observationsites/${id}`);
  if (r.kind === "ok") {
    if (!looksLikeSite(r.data)) return { kind: "error" };
    return { kind: "found", site: r.data as ObservationSiteDetail };
  }
  return r;
}

export async function getPublicSites(
  revalidateSeconds = REVALIDATE_SECONDS,
): Promise<ObservationSite[]> {
  const items = await collectPublicPages<ObservationSite>(
    (page) => `observationsites?page=${page}&size=${SITES_PAGE_SIZE}`,
    SAFETY_MAX_PAGES,
    true,
    revalidateSeconds,
  );
  return items ?? [];
}

function looksLikePost(v: unknown): v is PostDetailResponse {
  if (!v || typeof v !== "object" || Array.isArray(v)) return false;
  const o = v as Record<string, unknown>;
  return (
    typeof o.id === "number" && Number.isFinite(o.id) &&
    typeof o.title === "string" &&
    typeof o.type === "string"
  );
}

export type PublicPostResult =
  | { kind: "found"; post: PostDetailResponse }
  | { kind: "not-found" }
  | { kind: "error" };

export async function getPublicPostResult(id: number): Promise<PublicPostResult> {
  const r = await fetchPublicResult(`community/posts/${id}`);
  if (r.kind === "ok") {
    if (!looksLikePost(r.data)) return { kind: "error" };
    return { kind: "found", post: r.data };
  }
  return r;
}

export type BoardKind = "FREE" | "REVIEW" | "EDUCATION";

// 목록 한 쪽(최신순, 검색어 없음)을 서버 렌더 초기 데이터로 쓴다. 실패하면 null(클라이언트가 받는다).
export async function listPublicPosts(
  kind: BoardKind,
  page: number,
  size = 20,
): Promise<{ posts: PostSummary[]; totalPages: number } | null> {
  const body = asPage<PostSummary>(
    await fetchPublic(`community/${kind}/posts?page=${page}&size=${size}&sortBy=LATEST`),
  );
  if (!body) return null;
  return { posts: body.content, totalPages: body.totalPages ?? 0 };
}

export async function listPublicPostIds(
  type: "REVIEW" | "FREE" | "EDUCATION",
  maxPages: number,
  revalidateSeconds = REVALIDATE_SECONDS,
): Promise<{ id: number; updatedAt?: string; title?: string; summary?: string }[]> {
  const items = await collectPublicPages<PostSummary & { updatedAt?: string }>(
    (page) => `community/${type}/posts?page=${page}&size=${POSTS_PAGE_SIZE}`,
    maxPages,
    false,
    revalidateSeconds,
  );
  // 제목·요약은 사이트맵에서 내용 없는 글을 거르는 데만 쓴다.
  return (items ?? []).map((p) => ({
    id: p.id,
    updatedAt: p.updatedAt ?? p.createdAt,
    title: p.title,
    summary: p.contentSummary,
  }));
}
