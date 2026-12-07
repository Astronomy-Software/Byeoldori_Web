import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import "../../../../../tests/support/ts-hooks.mjs";
import type { NextRequest } from "next/server";

const { POST } = await import("./route.ts");

const SECRET = "whsec_route";
const DISCORD = "https://discord.test/webhook";
const sign = (body: string, secret = SECRET) => createHmac("sha1", secret).update(body).digest("hex");

let discordPosts: { url: string; body: string }[] = [];

beforeEach(() => {
  process.env.VERCEL_WEBHOOK_SECRET = SECRET;
  process.env.DISCORD_WEBHOOK_URL = DISCORD;
  discordPosts = [];
  globalThis.fetch = (async (input: RequestInfo | URL, init: RequestInit = {}) => {
    discordPosts.push({ url: String(input), body: String(init.body) });
    return new Response(null, { status: 204 });
  }) as typeof fetch;
});

function request(body: string, signature?: string): NextRequest {
  const headers = new Headers({ "content-type": "application/json" });
  if (signature !== undefined) headers.set("x-vercel-signature", signature);
  return new Request("https://byeoldori.test/api/webhooks/vercel", {
    method: "POST",
    headers,
    body,
  }) as unknown as NextRequest;
}

const event = (type: string) =>
  JSON.stringify({
    id: "evt",
    type,
    createdAt: 0,
    payload: {
      target: "production",
      deployment: { id: "d", url: "byeoldori.vercel.app", meta: { githubCommitSha: "abcdef123", githubCommitMessage: "커밋\n본문" } },
    },
  });

test("서명이 없으면 401 이고 디스코드로 보내지 않는다", async () => {
  const res = await POST(request(event("deployment.succeeded")));
  assert.equal(res.status, 401);
  assert.equal(discordPosts.length, 0);
});

test("서명이 틀리면(다른 비밀·잘린 값) 401 이고 디스코드로 보내지 않는다", async () => {
  const body = event("deployment.succeeded");
  for (const sig of [sign(body, "attacker"), sign(body).slice(0, 10), "", sign(body + "x")]) {
    const res = await POST(request(body, sig));
    assert.equal(res.status, 401, `signature=${sig}`);
  }
  assert.equal(discordPosts.length, 0);
});

test("올바른 서명이면 200 이고 디스코드에 배포 알림 embed 하나를 보낸다", async () => {
  const body = event("deployment.succeeded");
  const res = await POST(request(body, sign(body)));
  assert.equal(res.status, 200);
  assert.equal(discordPosts.length, 1);
  assert.equal(discordPosts[0].url, DISCORD);
  const sent = JSON.parse(discordPosts[0].body);
  assert.equal(sent.embeds.length, 1);
  assert.match(sent.embeds[0].fields.find((f: { name: string }) => f.name === "Commit").value, /^`abcdef1` 커밋$/);
});

test("서명은 맞지만 JSON 이 아니면 400, 모르는 이벤트는 200 ignored(디스코드 없음)", async () => {
  const bad = "not-json";
  assert.equal((await POST(request(bad, sign(bad)))).status, 400);
  const unknown = event("project.created");
  const res = await POST(request(unknown, sign(unknown)));
  assert.equal(res.status, 200);
  assert.equal(await res.text(), "ignored");
  assert.equal(discordPosts.length, 0);
});

test("비밀이나 디스코드 주소 설정이 없으면 서명과 관계없이 500(검증 생략 금지)", async () => {
  const body = event("deployment.succeeded");
  delete process.env.VERCEL_WEBHOOK_SECRET;
  assert.equal((await POST(request(body, sign(body, "")))).status, 500);
  process.env.VERCEL_WEBHOOK_SECRET = SECRET;
  delete process.env.DISCORD_WEBHOOK_URL;
  assert.equal((await POST(request(body, sign(body)))).status, 500);
  assert.equal(discordPosts.length, 0);
});

test("디스코드 전송이 실패해도 200 으로 답해 Vercel 재시도 폭주를 막는다", async () => {
  globalThis.fetch = (async () => {
    throw new TypeError("discord down");
  }) as typeof fetch;
  const originalWarn = console.warn;
  console.warn = () => {};
  try {
    const body = event("deployment.error");
    assert.equal((await POST(request(body, sign(body)))).status, 200);
  } finally {
    console.warn = originalWarn;
  }
});
