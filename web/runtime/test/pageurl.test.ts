// SLOP3-048: the shell tells the frame the page's public address with the
// view (origin and path), and slop.pageUrl() returns it; anything that is not
// a plain http(s) address without a query or fragment is ignored.
import assert from "node:assert/strict";
import { test } from "node:test";

const PARENT = "https://shell.example";
const parent = { postMessage() {} };
const on: Record<string, (e: unknown) => void> = {};
Object.assign(globalThis, {
  document: { getElementById: () => ({ textContent: JSON.stringify({ mode: "app", parentOrigin: PARENT }) }) },
  window: { parent, addEventListener: (type: string, h: (e: unknown) => void) => (on[type] = h) },
});
globalThis.fetch = (async () => new Promise(() => {})) as typeof fetch; // the stream stays open

const { state } = await import("../src/transport.ts");
const { slop } = await import("../src/caps.ts");
const view = (data: Record<string, unknown>, origin = PARENT) => on.message({ origin, source: parent, data: { slop: 1, type: "view", view: "v1", secret: "s1", ...data } });
const api = slop({ caps: {}, me: {} } as any) as any;

test("pageUrl is empty until the shell says", () => {
  assert.equal(api.pageUrl(), "");
});

test("the view's page becomes pageUrl", () => {
  view({ page: "https://apps.example/relay" });
  assert.equal(api.pageUrl(), "https://apps.example/relay");
  assert.equal(state.pageUrl, "https://apps.example/relay");
});

test("an address with a query, a fragment or another scheme is ignored", () => {
  for (const bad of ["https://apps.example/relay?k=secret", "https://apps.example/relay#x", "javascript:alert(1)", 42]) {
    view({ page: bad });
    assert.equal(api.pageUrl(), "https://apps.example/relay", String(bad));
  }
});

test("a message from another origin changes nothing", () => {
  view({ page: "https://evil.example/x" }, "https://evil.example");
  assert.equal(api.pageUrl(), "https://apps.example/relay");
});
