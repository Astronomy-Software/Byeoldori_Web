import { test } from "node:test";
import assert from "node:assert/strict";
import { buildUpstreamUrl } from "./proxy-target.ts";

const href = (backend: string, pathname: string, search = "") =>
  buildUpstreamUrl(backend, pathname, search)?.href ?? null;

test("앞의 /api/ 만 떼고 경로·쿼리를 백엔드에 붙인다", () => {
  const backend = "https://api.byeoldori.test";
  assert.equal(href(backend, "/api/auth/login"), "https://api.byeoldori.test/auth/login");
  assert.equal(href(backend, "/api/community/posts", "?page=2&q=%EB%B3%84"), "https://api.byeoldori.test/community/posts?page=2&q=%EB%B3%84");
  // 경로 안쪽의 "/api" 는 건드리지 않는다
  assert.equal(href(backend, "/api/docs/api/x"), "https://api.byeoldori.test/docs/api/x");
});

test("백엔드 주소의 기본 경로(예: /api)와 끝 슬래시를 유지·정리한다", () => {
  assert.equal(href("http://localhost:8080/api", "/api/users/me"), "http://localhost:8080/api/users/me");
  assert.equal(href("http://localhost:8080/api/", "/api/users/me"), "http://localhost:8080/api/users/me");
  assert.equal(href("http://localhost:8080/", "/api/users/me"), "http://localhost:8080/users/me");
});

test("/api/ 로 시작하지 않으면 null (/api@host, /apix, /api)", () => {
  const backend = "https://api.byeoldori.test";
  for (const p of ["/api@evil.example", "/api@evil.example/x", "/apix/y", "/api", "/other/api/x"]) {
    assert.equal(href(backend, p), null, p);
  }
});

test("다른 호스트로 풀리는 경로(//host, /\\host)는 null", () => {
  const backend = "https://api.byeoldori.test";
  for (const p of ["/api//evil.example/x", "/api/\\evil.example/x", "/api//evil.example"]) {
    assert.equal(href(backend, p), null, p);
  }
});

test("같은 origin 이어도 기본 경로 밖으로 나가면 null", () => {
  assert.equal(href("http://localhost:8080/api", "/api/../admin"), null);
  assert.equal(href("http://localhost:8080/api", "/api/%2e%2e/admin"), null);
  assert.equal(href("http://localhost:8080/api", "/api/x/../users"), "http://localhost:8080/api/users");
});

test("인코딩된 슬래시·@ 는 경로 문자로만 남는다", () => {
  const backend = "https://api.byeoldori.test";
  for (const p of ["/api/%2F%2Fevil.example", "/api/@evil.example/x", "/api/..%2f..%2fevil"]) {
    const url = buildUpstreamUrl(backend, p, "");
    assert.equal(url?.origin, "https://api.byeoldori.test", p);
  }
});

test("백엔드 주소 설정이 잘못되면 null", () => {
  assert.equal(href("not a url", "/api/x"), null);
});
