import { test } from "node:test";
import assert from "node:assert/strict";
import {
  comparePackages,
  findSourceProblems,
  findYoungPackages,
  listPackages,
  readExceptions,
} from "../scripts/check-dependencies.mjs";

const NOW = Date.parse("2026-12-02T00:00:00Z");
const daysAgo = (n) => NOW - n * 24 * 60 * 60 * 1000;
const entry = (name, version, extra = {}) => ({
  version,
  resolved: `https://registry.npmjs.org/${name}/-/${name.split("/").pop()}-${version}.tgz`,
  integrity: "sha512-abc==",
  ...extra,
});
const lock = (packages) => ({ packages: { "": { name: "root" }, ...packages } });

test("listPackages: 중첩·스코프·별칭은 실제 이름으로 읽고, 루트·링크·포함된 패키지는 뺀다", () => {
  const list = listPackages(
    lock({
      "node_modules/a": entry("a", "1.0.0"),
      "node_modules/a/node_modules/@s/b": entry("@s/b", "2.0.0"),
      "node_modules/alias": entry("real", "3.0.0", { name: "real" }),
      "node_modules/linked": { link: true, resolved: "packages/x" },
      "node_modules/a/node_modules/inside": { version: "1.0.0", inBundle: true },
    }),
  );
  assert.deepEqual(list.map((p) => p.id), ["a@1.0.0", "@s/b@2.0.0", "real@3.0.0"]);
});

test("findSourceProblems: 공식 저장소의 그 패키지·버전 파일이고 sha512 값이 있어야 통과", () => {
  const check = (e) => findSourceProblems(listPackages(lock({ "node_modules/@s/b": e }))).length;
  assert.equal(check(entry("@s/b", "2.0.0")), 0);
  assert.equal(check(entry("@s/b", "2.0.0", { resolved: "https://evil.example/b-2.0.0.tgz" })), 1);
  // 공식 저장소이지만 다른 패키지나 다른 버전의 파일
  assert.equal(check(entry("@s/b", "2.0.0", { resolved: "https://registry.npmjs.org/other/-/other-2.0.0.tgz" })), 1);
  assert.equal(check(entry("@s/b", "2.0.0", { resolved: "https://registry.npmjs.org/@s/b/-/b-2.0.1.tgz" })), 1);
  assert.equal(check(entry("@s/b", "2.0.0", { resolved: "git+ssh://git@github.com/s/b.git#abc" })), 1);
  assert.equal(check(entry("@s/b", "2.0.0", { resolved: undefined })), 1);
  assert.equal(check(entry("@s/b", "2.0.0", { integrity: undefined })), 1);
  assert.equal(check(entry("@s/b", "2.0.0", { integrity: "sha1-abc=" })), 1);
});

test("comparePackages: 새 버전과, 같은 버전인데 무결성 값이 바뀐 것을 찾는다", () => {
  const before = listPackages(lock({ "node_modules/a": entry("a", "1.0.0"), "node_modules/b": entry("b", "1.0.0") }));
  const after = listPackages(
    lock({
      "node_modules/a": entry("a", "1.0.1"),
      "node_modules/b": entry("b", "1.0.0", { integrity: "sha512-changed==" }),
      "node_modules/x/node_modules/a": entry("a", "1.0.1"),
    }),
  );
  const { added, tampered } = comparePackages(before, after);
  assert.deepEqual(added.map((p) => p.id), ["a@1.0.1"]);
  assert.deepEqual(tampered, ["b@1.0.0"]);
});

test("findYoungPackages: 14일이 안 됐거나 게시일을 모르면 실패하고, 예외는 정확히 그 버전만 허용한다", async () => {
  const ages = { "old@1.0.0": 14, "new@1.0.0": 13.9, "urgent@2.0.0": 1, "urgent@2.0.1": 1 };
  const packages = [...Object.keys(ages), "unknown@1.0.0"].map((id) => ({ id }));
  const { allowed } = readExceptions(
    [{ package: "urgent@2.0.0", reason: "원격 코드 실행 취약점의 유일한 수정 버전이라 바로 올린다", recheck: "2026-12-15" }],
    NOW,
  );
  const r = await findYoungPackages(packages, async (p) => (p.id in ages ? daysAgo(ages[p.id]) : null), allowed, NOW);
  assert.deepEqual(r.problems.map((p) => p.split(":")[0]), ["new@1.0.0", "unknown@1.0.0", "urgent@2.0.1"]);
  assert.equal(r.excepted.length, 1);
  assert.match(r.excepted[0], /^urgent@2\.0\.0\(1일\)/);
});

test("findYoungPackages: 조회가 실패하면 통과시키지 않고 오류를 올린다", async () => {
  await assert.rejects(
    findYoungPackages([{ id: "a@1.0.0" }], async () => { throw new Error("HTTP 503"); }, new Map(), NOW),
    /503/,
  );
});

test("readExceptions: 이유·날짜·정확한 버전이 없으면 거부하고, 지난 예외는 쓰지 않는다", () => {
  const reason = "원격 코드 실행 취약점의 유일한 수정 버전이라 바로 올린다";
  const run = (e) => {
    const r = readExceptions([e], NOW);
    return [r.allowed.size, r.problems.length];
  };
  assert.deepEqual(run({ package: "@s/a@1.0.0", reason, recheck: "2026-12-16" }), [1, 0]);
  assert.deepEqual(run({ package: "a@1.0.0", reason, recheck: "2026-12-02" }), [1, 0]); // 당일까지 유효
  assert.deepEqual(run({ package: "a@1.0.0", reason, recheck: "2026-12-01" }), [0, 0]); // 지남
  assert.deepEqual(run({ package: "a@1.0.0", reason: "급함", recheck: "2026-12-16" }), [0, 1]);
  assert.deepEqual(run({ package: "a@1.0.0", reason }), [0, 1]);
  assert.deepEqual(run({ package: "a@1.0.0", reason, recheck: "2027-06-01" }), [0, 1]); // 너무 멂
  assert.deepEqual(run({ package: "a@^1.0.0", reason, recheck: "2026-12-16" }), [0, 1]);
  assert.deepEqual(run({ package: "a", reason, recheck: "2026-12-16" }), [0, 1]);
});
