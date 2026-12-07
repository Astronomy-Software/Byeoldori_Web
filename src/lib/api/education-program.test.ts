import { test } from "node:test";
import assert from "node:assert/strict";
import "../../../tests/support/ts-hooks.mjs";

const api = await import("./education-program.ts");

test("programPath: id 를 경로 한 칸으로 인코딩한다", () => {
  assert.equal(api.programPath("665f1c2ab3"), "education/programs/665f1c2ab3");
  assert.equal(api.programPath("../admin"), "education/programs/..%2Fadmin");
  assert.equal(api.programPath("a?b#c d"), "education/programs/a%3Fb%23c%20d");
});

test("id 를 받는 호출들은 인코딩된 경로로 요청한다", async () => {
  const urls: string[] = [];
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    urls.push(String(input));
    return new Response(null, { status: 204 });
  }) as typeof fetch;
  const id = "../x";
  await api.getProgram(id);
  await api.updateProgram(id, {});
  await api.submitProgram(id);
  await api.publishProgram(id);
  await api.rejectProgram(id);
  await api.deleteProgram(id);
  await api.incrementProgramView(id);
  await api.submitQuizAttempt(id, []);
  await api.getQuizStats(id);
  assert.deepEqual(urls, [
    "/api/education/programs/..%2Fx",
    "/api/education/programs/..%2Fx",
    "/api/education/programs/..%2Fx/submit",
    "/api/education/programs/..%2Fx/publish",
    "/api/education/programs/..%2Fx/reject",
    "/api/education/programs/..%2Fx",
    "/api/education/programs/..%2Fx/view",
    "/api/education/programs/..%2Fx/quiz-attempts",
    "/api/education/programs/..%2Fx/quiz-stats",
  ]);
});
