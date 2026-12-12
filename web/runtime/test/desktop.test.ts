// desktop.ts against a scripted shell (SLOP-015): null outside Slop
// Desktop, every call one ask("desktop", {op}), lease ops carry the lease,
// a batch is one op, errors keep their code, and window messages arrive.
import assert from "node:assert/strict";
import { test } from "node:test";

const PARENT = "https://shell.example";
const sent: any[] = [];
let answer: (op: any) => any = () => ({ result: { installed: true, features: ["tray"] } });
const on: Record<string, (e: unknown) => void> = {};
const parent = {
  postMessage(m: any) {
    if (m.type !== "desktop") return;
    sent.push(m.op);
    const reply = answer(m.op);
    queueMicrotask(() => on.message({ origin: PARENT, source: parent, data: { slop: 1, id: m.id, ...reply } }));
  },
};
Object.assign(globalThis, {
  document: { getElementById: () => ({ textContent: JSON.stringify({ mode: "app", parentOrigin: PARENT }) }) },
  window: { parent, addEventListener: (type: string, h: (e: unknown) => void) => (on[type] = h) },
});

const { desktop } = await import("../src/desktop.ts");

test("null when the shell says not installed", async () => {
  answer = () => ({ result: { installed: false } });
  assert.equal(await desktop(), null);
  answer = () => ({ error: { code: "unavailable", message: "not in Slop Desktop" } });
  assert.equal(await desktop(), null);
});

test("ops, leases, batches, errors and messages", async () => {
  answer = (op) => {
    if (op.op === "hello") return { result: { installed: true, features: ["tray", "windows"] } };
    if (op.op === "lease") return { result: { id: "L1" } };
    if (op.op === "create") return { result: { id: `live:view:v/${op.id}` } };
    if (op.op === "set" && op.node === "tray:nope") return { error: { code: "not_found", message: "no tray:nope" } };
    return { result: null };
  };
  const desk: any = await desktop();
  assert.deepEqual(desk.features, ["tray", "windows"]);
  sent.length = 0;

  await desk.live.tray("notes").status("busy");
  await desk.live.menu("#export").disable();
  await desk.live.window("quick").open({ id: 3 });
  assert.deepEqual(sent, [
    { op: "set", node: "tray:notes", props: { status: "busy" } },
    { op: "set", menu: "#export", props: { enabled: false } },
    { op: "window", id: "quick", action: "open", args: { id: 3 } },
  ]);

  sent.length = 0;
  const lease = await desk.live.lease({ ttl: "30s", label: "Importing" });
  await lease.tray("notes").status("idle");
  await lease.release();
  assert.deepEqual(sent, [
    { op: "lease", ttl: "30s", label: "Importing" },
    { op: "set", node: "tray:notes", props: { status: "idle" }, lease: "L1" },
    { op: "release", lease: "L1" },
  ]);

  sent.length = 0;
  await desk.live.batch((t: any) => {
    t.tray("notes").set({ badge: 2 }).status("attention");
    t.window("quick").set({ opacity: 0.5 });
  });
  assert.deepEqual(sent, [{ op: "batch", ops: [
    { node: "tray:notes", props: { badge: 2 } },
    { node: "tray:notes", props: { status: "attention" } },
    { node: "window:quick", props: { opacity: 0.5 } },
  ] }]);

  sent.length = 0;
  const w = await desk.live.create.window("preview").page("/note/1").size(400, 300).alwaysOnTop().open();
  await w.close();
  assert.deepEqual(sent, [
    { op: "create", kind: "window", id: "preview", props: { page: "/note/1", size: [400, 300], onTop: true }, args: {} },
    { op: "window", id: "live:view:v/preview", action: "close", args: {} },
  ]);

  await assert.rejects(desk.live.tray("nope").set({ badge: 1 }), (e: any) => e.code === "not_found" && /no tray:nope/.test(e.message));
  await assert.rejects(desk.live.tray("notes").status("sleepy"), (e: any) => e.code === "invalid_argument");

  const got: unknown[] = [];
  desk.onMessage((d: unknown) => got.push(d));
  on.message({ origin: PARENT, source: parent, data: { slop: 1, type: "desktop.message", data: { hi: 1 } } });
  assert.deepEqual(got, [{ hi: 1 }]);
});

test("asTools: tools from the plan's ids, owned by the agent, confirm marked", async () => {
  answer = (op) => (op.op === "hello" ? { result: { installed: true, features: ["tray", "windows"], ids: { window: ["quick"], tray: ["notes"] } } } : { result: null });
  const desk: any = await desktop();
  const tools = desk.asTools({ allow: ["window.open", "tray.status", "notify"], confirm: ["window.open"], as: "helper" });
  assert.deepEqual(tools.map((t: any) => t.name), ["desktop_window_open", "desktop_tray_status", "desktop_notify"]);
  assert.deepEqual(tools[0].inputSchema.properties.id.enum, ["quick"]);
  sent.length = 0;
  await tools[0].execute({ id: "quick" });
  await tools[1].execute({ id: "notes", status: "busy" });
  assert.deepEqual(sent, [
    { op: "window", id: "quick", action: "open", args: {}, agent: "helper", confirm: true },
    { op: "set", node: "tray:notes", props: { status: "busy" }, agent: "helper", confirm: false },
  ]);
  assert.throws(() => desk.asTools({ allow: ["shortcut.register"] }), /not offered to agents/);
  // the window.create tool is one create operation, which opens the window
  sent.length = 0;
  const [create] = desk.asTools({ allow: ["window.create"], as: "helper" });
  await create.execute({ id: "peek", page: "/note/1" });
  assert.deepEqual(sent, [{ op: "create", kind: "window", id: "peek", props: { page: "/note/1" }, agent: "helper", confirm: false }]);
});
