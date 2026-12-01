import { test } from "node:test";
import assert from "node:assert/strict";
import { escapeHtml } from "./html-escape.ts";

test("escapeHtml: 태그·따옴표·앰퍼샌드를 글자로 바꾼다", () => {
  assert.equal(escapeHtml(`<img src=x onerror="a('b')">&`), "&lt;img src=x onerror=&quot;a(&#39;b&#39;)&quot;&gt;&amp;");
  assert.equal(escapeHtml("별마로 천문대"), "별마로 천문대");
});
