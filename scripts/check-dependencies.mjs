#!/usr/bin/env node
// 패키지를 설치하기 전에(npm ci 앞에서) 잠금 파일을 검사한다. 설치도 실행도 하지 않고 공개 정보만 조회한다.
//   node scripts/check-dependencies.mjs [--base <비교할 이전 package-lock.json>]
//
// 1) 받는 곳: npm 공식 저장소의 그 패키지·버전 파일이고 sha512 무결성 값이 있어야 한다.
//    이전 잠금 파일과 같은 버전인데 무결성 값이 바뀌었으면 실패.
// 2) 악성 신고: 잠금 파일의 모든 버전을 GitHub 악성 패키지 권고에서 조회한다. 예외를 허용하지 않는다.
// 3) 나이(--base 가 있을 때): 새로 들어오거나 바뀐 버전은 나온 지 14일이 지나야 한다. 갓 나온 버전은 악성 코드가
//    섞여 있어도 아직 발견되지 않았을 수 있다(2026-12-02: 보안 업데이트 #88 에 14일이 안 된 버전 74개가 들어갔다).
//    긴급 보안 수정만 dependency-exceptions.json 에 이유와 다시 확인할 날짜를 적어 예외로 허용한다.
// 조회에 실패하면 통과시키지 않는다.
//
// 한계: Vercel 은 이 CI 와 따로 설치하므로 막지 못한다. 개발자 PC 의 npm install 도 막지 못한다.
// 이 검사를 고치는 PR 은 검사 자체를 무력화할 수 있으니 리뷰에서 확인해야 한다.
import { readFileSync, existsSync } from "node:fs";
import { pathToFileURL } from "node:url";

export const MIN_AGE_DAYS = 14;
const MAX_EXCEPTION_DAYS = 30;
const MIN_REASON_LENGTH = 20;
const DAY_MS = 24 * 60 * 60 * 1000;

/** 잠금 파일에서 설치될 패키지 목록을 뽑는다. 루트·링크와, 다른 패키지 압축 파일에 들어 있는 것은 따로 받지 않으므로 뺀다. */
export function listPackages(lock) {
  const out = [];
  for (const [path, entry] of Object.entries(lock.packages ?? {})) {
    if (!path.includes("node_modules/") || entry.link || entry.inBundle) continue;
    const name = entry.name ?? path.slice(path.lastIndexOf("node_modules/") + "node_modules/".length);
    out.push({
      id: `${name}@${entry.version}`,
      name,
      version: entry.version,
      resolved: entry.resolved,
      integrity: entry.integrity,
      path,
    });
  }
  return out;
}

/** 받는 주소가 npm 공식 저장소의 그 패키지·그 버전 파일인지, sha512 무결성 값이 있는지 확인한다. */
export function findSourceProblems(packages) {
  const problems = [];
  for (const p of packages) {
    const file = `${p.name.split("/").pop()}-${p.version}.tgz`;
    const expected = `https://registry.npmjs.org/${p.name}/-/${file}`;
    if (p.resolved !== expected) problems.push(`${p.path}: 받는 주소가 다르다(${p.resolved ?? "없음"}, 기대 ${expected})`);
    if (!/(^|\s)sha512-[A-Za-z0-9+/]+={0,2}(\s|$)/.test(p.integrity ?? "")) problems.push(`${p.path}: sha512 무결성 값이 없다`);
  }
  return problems;
}

/** 이전 잠금 파일에 없던 버전과, 같은 버전인데 무결성 값이 바뀐 것을 찾는다. */
export function comparePackages(before, after) {
  const known = new Map(before.map((p) => [p.id, p.integrity]));
  const added = new Map();
  const tampered = new Set();
  for (const p of after) {
    if (!known.has(p.id)) added.set(p.id, p);
    else if (known.get(p.id) !== p.integrity) tampered.add(p.id);
  }
  return { added: [...added.values()], tampered: [...tampered] };
}

/** 예외 목록을 읽어 쓸 수 있는 것만 돌려준다. 이유가 짧거나, 날짜가 지났거나 너무 멀면 쓸 수 없다. */
export function readExceptions(list, now) {
  const allowed = new Map();
  const problems = [];
  for (const e of list) {
    const recheck = /^\d{4}-\d{2}-\d{2}$/.test(e.recheck ?? "") ? Date.parse(`${e.recheck}T23:59:59Z`) : NaN;
    const days = (recheck - now) / DAY_MS;
    if (!/^(@[^/@]+\/)?[^/@]+@\d+\.\d+\.\d+\S*$/.test(e.package ?? "")) problems.push(`예외의 package 는 이름@정확한버전 이어야 한다: ${e.package}`);
    else if ((e.reason ?? "").trim().length < MIN_REASON_LENGTH) problems.push(`${e.package}: 예외 이유를 ${MIN_REASON_LENGTH}자 이상 적어야 한다`);
    else if (Number.isNaN(days)) problems.push(`${e.package}: recheck 를 YYYY-MM-DD 로 적어야 한다`);
    else if (days > MAX_EXCEPTION_DAYS + 1) problems.push(`${e.package}: recheck 는 ${MAX_EXCEPTION_DAYS}일 안이어야 한다(${e.recheck})`);
    else if (days >= 0) allowed.set(e.package, e);
    // 날짜가 지난 예외는 쓰지 않는다. 그때도 14일이 안 됐으면 아래 나이 검사에서 걸린다.
  }
  return { allowed, problems };
}

/** publishedAt(패키지) 는 게시 시각(ms), 모르면 null 을 돌려준다. 게시 시각을 모르면 실패로 본다. */
export async function findYoungPackages(packages, publishedAt, allowed, now) {
  const problems = [];
  const excepted = [];
  for (let i = 0; i < packages.length; i += 8) {
    await Promise.all(
      packages.slice(i, i + 8).map(async (p) => {
        const at = await publishedAt(p);
        if (at === null) {
          problems.push(`${p.id}: 게시일을 확인하지 못했다`);
          return;
        }
        const age = (now - at) / DAY_MS;
        if (age >= MIN_AGE_DAYS) return;
        if (allowed.has(p.id)) excepted.push(`${p.id}(${Math.floor(age)}일): ${allowed.get(p.id).reason}`);
        else problems.push(`${p.id}: 나온 지 ${Math.floor(age)}일밖에 안 됐다(기준 ${MIN_AGE_DAYS}일)`);
      }),
    );
  }
  return { problems: problems.sort(), excepted: excepted.sort() };
}

async function fetchJson(url, headers = {}) {
  let last;
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      const res = await fetch(url, { headers, signal: AbortSignal.timeout(30_000) });
      if (res.status === 404) return null;
      if (res.ok) return await res.json();
      last = new Error(`HTTP ${res.status}`);
    } catch (e) {
      last = e;
    }
    await new Promise((r) => setTimeout(r, attempt * 2000));
  }
  throw new Error(`조회 실패 ${new URL(url).host}: ${last.message}`);
}

async function npmPublishedAt(p) {
  const meta = await fetchJson(`https://registry.npmjs.org/${p.name.replace("/", "%2F")}`);
  const at = Date.parse(meta?.time?.[p.version] ?? "");
  return Number.isNaN(at) ? null : at;
}

async function findMalware(packages) {
  const headers = { Accept: "application/vnd.github+json", "User-Agent": "dependency-check" };
  // 권한이 필요 없는 공개 정보다. 토큰은 조회 횟수 제한을 피하는 데만 쓴다.
  if (process.env.GITHUB_TOKEN) headers.Authorization = `Bearer ${process.env.GITHUB_TOKEN}`;
  const ids = [...new Set(packages.map((p) => p.id))];
  const found = [];
  for (let i = 0; i < ids.length; i += 60) {
    const affects = ids.slice(i, i + 60).map(encodeURIComponent).join(",");
    const list = await fetchJson(
      `https://api.github.com/advisories?type=malware&ecosystem=npm&per_page=100&affects=${affects}`,
      headers,
    );
    if (!Array.isArray(list)) throw new Error("악성 패키지 권고의 응답 형식이 다르다");
    for (const a of list) found.push(`${a.ghsa_id} ${a.summary}`);
  }
  return { count: ids.length, found };
}

async function main(args) {
  const read = (file) => JSON.parse(readFileSync(file, "utf8"));
  const baseFile = args[0] === "--base" ? args[1] : null;
  if (args.length && !baseFile) throw new Error("사용법: node scripts/check-dependencies.mjs [--base <이전 package-lock.json>]");
  const now = Date.now();
  const packages = listPackages(read("package-lock.json"));
  if (packages.length === 0) throw new Error("잠금 파일에서 패키지를 찾지 못했다");
  const problems = findSourceProblems(packages);

  const malware = await findMalware(packages);
  console.log(`악성 패키지 권고: 버전 ${malware.count}개 조회, ${malware.found.length}건`);
  for (const m of malware.found) problems.push(`악성 패키지 권고에 해당한다(예외 없음): ${m}`);

  if (baseFile) {
    const { added, tampered } = comparePackages(listPackages(read(baseFile)), packages);
    for (const id of tampered) problems.push(`${id}: 같은 버전인데 무결성 값이 바뀌었다`);
    const file = "dependency-exceptions.json";
    const exceptions = readExceptions(existsSync(file) ? read(file).exceptions : [], now);
    problems.push(...exceptions.problems);
    const young = await findYoungPackages(added, npmPublishedAt, exceptions.allowed, now);
    console.log(`새로 들어오거나 바뀐 버전: ${added.length}개, 예외로 허용 ${young.excepted.length}개`);
    for (const e of young.excepted) console.log(`  예외: ${e}`);
    problems.push(...young.problems);
  } else {
    console.log("비교할 이전 잠금 파일이 없어 나이 검사는 하지 않았다");
  }

  if (problems.length) {
    console.error(`\n설치 전 의존성 검사 실패 ${problems.length}건:`);
    for (const p of problems) console.error(`  - ${p}`);
    console.error("\n14일이 지난 버전으로 바꾸세요: npm install --package-lock-only --ignore-scripts --before=<14일 전 날짜>");
    return 1;
  }
  console.log(`설치 전 의존성 검사 통과(받을 패키지 ${packages.length}개)`);
  return 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main(process.argv.slice(2)).then(
    (code) => {
      process.exitCode = code;
    },
    (e) => {
      console.error(`설치 전 의존성 검사를 끝내지 못했다(통과로 보지 않음): ${e.message}`);
      process.exitCode = 1;
    },
  );
}
