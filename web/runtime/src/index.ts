// window.claude: use(name) resolves a capability's namespace or null. The
// table comes from the view's hello (what this view may run), not from the
// page; nothing else is promised on window.claude.
import { artifact, assets, comments, downloads, files, slop, user } from "./caps.ts";
import { grantFor, initPermissions, permissions } from "./consent.ts";
import { db } from "./db.ts";
import { desktop } from "./desktop.ts";
import { lobby } from "./room.ts";
import { agent } from "./agent.ts";
import { sample } from "./sample.ts";
import { staticDb, staticUser } from "./static.ts";
import { boot, connect, type Hello } from "./transport.ts";
import { syncFragment } from "./url.ts";
import type { Body } from "./util.ts";

const memo = new Map<string, Promise<unknown>>();

async function resolve(name: string): Promise<unknown> {
  if (boot.mode === "static") {
    if (name === "db") return staticDb((boot.runtime?.docs ?? {}) as Record<string, Body>);
    if (name === "user") return staticUser;
    return null;
  }
  const h: Hello | null = await connect();
  initPermissions(h);
  if (name === "permissions") return permissions;
  if (!h) return null;
  if (name === "self") name = "artifact";
  if (!(name in h.caps)) return null;
  switch (name) {
    case "db":
      return db;
    case "user":
      return user(h);
    case "room":
      return lobby();
    case "comments":
      return comments(h, grantFor(name));
    case "assets":
      return assets;
    case "downloads":
      return downloads;
    case "files":
      return files();
    case "artifact":
      return artifact;
    case "sample":
      return sample(h, grantFor(name));
    case "agent":
      return agent(grantFor(name));
    case "slop":
      return slop(h);
    case "desktop":
      return desktop();
  }
  return null;
}

function use(name: string): Promise<unknown> {
  if (typeof name !== "string") return Promise.resolve(null);
  let p = memo.get(name);
  if (!p) {
    // Never within the page's first run: resolve after a macrotask.
    p = new Promise((r) => setTimeout(r, 0)).then(() => resolve(name)).catch((e) => {
      console.warn("claude.use(" + name + "):", e);
      return null;
    });
    memo.set(name, p);
  }
  return p;
}

const claude = Object.freeze({ use });
try {
  Object.defineProperty(window, "claude", { value: claude, writable: false, configurable: false, enumerable: true });
} catch {
  (window as unknown as { claude: unknown }).claude = claude;
}

// In the Workshop, connect at boot rather than at the first use(): the
// shell opened a view for this page already, and its stream carries the
// reload after a publish to every open page, including pages that never
// call use().
if (boot.mode === "app") void connect();

// The page's fragment and the address bar's, kept the same (deep links).
syncFragment();
