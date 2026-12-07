import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import "../../tests/support/ts-hooks.mjs";
import { installBrowserEnv } from "../../tests/support/browser-env.mjs";
import type { EduStep } from "../types/education.ts";
import type { ProgramDetail } from "./api/education-program.ts";

installBrowserEnv();
const { detailToProgram, loadProgramById } = await import("./education-program-loader.ts");

const detail = (over: Partial<ProgramDetail> = {}): ProgramDetail => ({
  id: "p1",
  title: "겨울 별자리",
  subtitle: null,
  difficulty: null,
  schemaVersion: 1,
  steps: [],
  status: "PUBLISHED",
  authorId: 1,
  ...over,
});

let fetched: string[] = [];
let imageResponse: (url: string) => Response;
let programResponse: () => Response;

beforeEach(() => {
  fetched = [];
  imageResponse = () => new Response(new Blob(["img"], { type: "image/png" }), { status: 200 });
  programResponse = () => new Response("{}", { status: 500 });
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const url = String(input);
    fetched.push(url);
    if (url.startsWith("/api/")) return programResponse();
    return imageResponse(url);
  }) as typeof fetch;
});

const envelope = (data: unknown) =>
  new Response(JSON.stringify({ success: true, data }), { status: 200, headers: { "content-type": "application/json" } });

test("detailToProgram: null 부제·난이도는 undefined·BEGINNER 로 바꾸고 단계는 그대로 둔다", () => {
  const steps = [{ type: "narration", text: "안녕" }] as unknown as EduStep[];
  assert.deepEqual(detailToProgram(detail({ steps })), {
    id: "p1",
    title: "겨울 별자리",
    subtitle: undefined,
    difficulty: "BEGINNER",
    steps,
  });
  assert.equal(detailToProgram(detail({ subtitle: "부제", difficulty: "ADVANCED" })).difficulty, "ADVANCED");
});

test("loadProgramById: http 이미지(중첩 composite 포함)만 미리 받아 blob URL 로 바꾼다", async () => {
  const steps = [
    { type: "show-image", imageUrl: "https://cdn.test/a.png" },
    { type: "show-image", imageUrl: "/local/b.png" },
    { type: "composite", steps: [{ type: "show-image", imageUrl: "https://cdn.test/c.png" }] },
    { type: "narration", text: "x" },
  ] as unknown as EduStep[];
  programResponse = () => envelope(detail({ steps }));
  const program = await loadProgramById("p1");
  assert.deepEqual(fetched, ["/api/education/programs/p1", "https://cdn.test/a.png", "https://cdn.test/c.png"]);
  assert.match(program.steps[0].imageUrl!, /^blob:/);
  assert.equal(program.steps[1].imageUrl, "/local/b.png");
  assert.match(program.steps[2].steps![0].imageUrl!, /^blob:/);
});

test("loadProgramById: 이미지가 404 이거나 받다 실패하면 원래 URL 을 두고 나머지를 계속한다", async () => {
  const steps = [
    { type: "show-image", imageUrl: "https://cdn.test/404.png" },
    { type: "show-image", imageUrl: "https://cdn.test/down.png" },
    { type: "show-image", imageUrl: "https://cdn.test/ok.png" },
  ] as unknown as EduStep[];
  programResponse = () => envelope(detail({ steps }));
  imageResponse = (url) => {
    if (url.endsWith("404.png")) return new Response("<html>not found</html>", { status: 404 });
    if (url.endsWith("down.png")) throw new TypeError("network");
    return new Response(new Blob(["img"]), { status: 200 });
  };
  const program = await loadProgramById("p1");
  assert.equal(program.steps[0].imageUrl, "https://cdn.test/404.png");
  assert.equal(program.steps[1].imageUrl, "https://cdn.test/down.png");
  assert.match(program.steps[2].imageUrl!, /^blob:/);
});

test("loadProgramById: 프로그램 조회 실패는 그대로 던진다(화면이 오류 상태를 보여 준다)", async () => {
  programResponse = () =>
    new Response(JSON.stringify({ success: false, message: "없는 프로그램" }), {
      status: 404,
      headers: { "content-type": "application/json" },
    });
  await assert.rejects(loadProgramById("nope"), (e: unknown) => (e as { status?: number }).status === 404);
});
