// actor.d.ts: slop's actor runtime, as an app's actor sees it. The
// globals (defineActor, use, require, console), the ctx every handler
// receives, the definition defineActor takes, and the modules use() returns
// that are built into slop. The Go modules an app may also use are in
// modules.d.ts, which adds them to SlopModules and SlopRequire.
//
// Written by hand (pkg/actor/types/actor.d.ts in slop); TestActorTypesDrift
// fails when the runtime has a property this file does not declare.

type Json = string | number | boolean | null | Json[] | { [key: string]: Json };
type Awaitable<T> = T | Promise<T>;
/** A row of an SQL query: column name → value. */
type Row = Record<string, unknown>;
/** The levels an action may require. */
type Level = "view" | "interact" | "admin" | "owner";

// ---- who is calling, and the turn --------------------------------------

/** Who the event is for. Alarms, reactors and other stores' calls come from "store:<id>". */
interface Visitor {
  /** usr_…, store:<id>, or absent for a visitor without an id. */
  id?: string;
  /** Their name, when app.json asks for the profile scope; otherwise "". */
  name: string;
  /** The audience they belong to (member, subscriber, guest, …). */
  audience: string;
  /** Their level on this store: none, self, view, interact, admin or owner. */
  level: string;
  guest: boolean;
  subscribed: boolean;
  /** What their language-model budget allows, when they have one: remaining is cut to what the caller's delegate chain has left when a delegate's budget is lower (source is then that delegate's id). */
  llm?: { allowed: boolean; budget?: number; used: number; remaining: number | null; source?: string };
  /** When the store acts as itself (a reactor, another store's call made {as: 'self'}): the id of who made it act. Provenance, not authority. */
  cause?: string;
  /**
   * What the caller's delegate chain claims for this app (`slop delegate new … --claims <app>='{…}'`):
   * the nearest link that has claims for this app. null for a session, the store, or a chain without
   * claims for this app. Another app's claims are never shown. slop never reads claims; the app decides
   * what they mean, and may check that each link narrows the one before (via.delegate.claims). Tell
   * whether the caller has claims here by via.delegate.claimed, not by this being truthy: a delegate
   * made before slop refused claims that are not an object may carry null here.
   */
  claims: Json | null;
  /** How the caller came in: the door and the credential. */
  via: VisitorVia;
}

/**
 * How an event's caller came in (ctx.visitor.via). `door` is informational
 * (the CLI's door is a header the client sets); `kind` is what the caller
 * proved. Keep an operation to a person's own hand with
 * `ctx.visitor.via.kind === 'session' && !ctx.visitor.via.agent`.
 */
interface VisitorVia {
  /** cli, http, mcp, eval, office or page for calls (an app verb's calls keep the door the verb was reached by; verb when it had none); route for an HTTP route; actor for a call from another store's actor; alarm, reactor or setup. */
  door: string;
  /** session (a person in a browser: a guest's account too, which ctx.visitor.guest says), delegate (a delegate's secret from the CLI, MCP or the API; also an admin's call as someone else, and a person whose call another store passed on), store (the store itself: alarms, reactors, setup, or another store's actor acting as itself), system, or none (a visitor without an id). */
  kind: 'session' | 'delegate' | 'store' | 'system' | 'none';
  /** The delegate the caller presented, when there is one (kind is delegate); absent otherwise. Never its secret. */
  delegate?: ViaDelegate;
  /** true when an assistant inside the visitor's page made the call for them (the page's slop.call(action, args, {via: 'agent'})), or a store passed such a call on; absent otherwise. A page adds it to its assistant's calls; keep what is the person's own to calls with kind session and no agent. */
  agent?: true;
}

/** The delegate a caller presented (ctx.visitor.via.delegate). */
interface ViaDelegate {
  /** dlg_… (tok_… for tokens made before delegates). */
  id: string;
  /** The name its person gave it, with the profile scope (like the visitor's name); otherwise null. */
  name: string | null;
  /** The delegate it was minted from; null for a root (minted from a session). */
  parent: string | null;
  /** Its chain of delegate ids, root first; the last is id. */
  chain: string[];
  /** This app's claims at each link of chain, root first (null where a link has none). */
  claims: (Json | null)[];
  /** Whether each link of chain has claims for this app: the one way to tell a link without claims from one whose claims are null. slop refuses claims that are not a JSON object when a delegate is made; one made before it did may carry null, a list or a scalar, which an app treats as claims it cannot read, never as none. */
  claimed: boolean[];
}

/** What every handler receives first. A turn is one transaction: ctx.now and ctx.rev change after an await. */
interface Ctx {
  visitor: Visitor;
  /** The same as visitor. */
  principal: Visitor;
  store: { id: string; type: string };
  app: { id: string; version: number };
  event: { kind: "action" | "http" | "alarm" | "reactor" | "setup" | "cont"; name: string; late: boolean };
  /** use('storage'). */
  readonly storage: StorageModule;
  /** When this turn started (ms). */
  readonly now: number;
  /** The store's rev when this turn started. */
  readonly rev: number;
  /** Throws permission_denied unless the visitor has the level. */
  need(level: Level): void;
  /** Throws audience_required unless the visitor is in the audience. */
  needAudience(audience: string): void;
  /** Throws an error with this code; the caller receives {code, message}. */
  fail(code: string, message: string): never;
  log(...args: unknown[]): void;
}

// ---- the definition -----------------------------------------------------

/** An action as a page calls it: (await claude.use('slop')).actions.<name>(args). */
interface ActionDef<A = any, R = unknown> {
  /** The level the visitor needs; an action that declares none needs admin. */
  requires?: Level;
  /**
   * The arguments' JSON Schema: checked before run (a wrong shape is
   * invalid_argument), and actions.d.ts declares the action from it.
   * defineAction types run's args from it.
   */
  args?: JsonSchema;
  /** The result's JSON Schema: not checked; actions.d.ts declares the result from it. */
  result?: JsonSchema;
  run(ctx: Ctx, args: A): Awaitable<R>;
}
type Action<A = any, R = unknown> = ActionDef<A, R> | ((ctx: Ctx, args: A) => Awaitable<R>);

// ---- schemas ----------------------------------------------------------------

/** A JSON Schema (draft 2020-12): an object, or true (anything) or false (nothing). */
type JsonSchema = boolean | { readonly [keyword: string]: unknown };
type SchemaRequired<S> = S extends { readonly required: readonly (infer R)[] } ? R : never;
type SchemaFlat<T> = { [K in keyof T]: T[K] } & {};
type SchemaObject<S> = S extends { readonly properties: infer P }
  ? SchemaFlat<
      { -readonly [K in keyof P & string as K extends SchemaRequired<S> ? K : never]: FromSchema<P[K]> } &
      { -readonly [K in keyof P & string as K extends SchemaRequired<S> ? never : K]?: FromSchema<P[K]> } &
      (S extends { readonly additionalProperties: false } ? {}
        : S extends { readonly additionalProperties: infer X } ? { [k: string]: FromSchema<X> | FromSchema<P[keyof P]> }
        : {})>
  : S extends { readonly additionalProperties: false } ? Record<string, never>
  : S extends { readonly additionalProperties: infer X } ? Record<string, FromSchema<X>>
  : Record<string, unknown>;
type SchemaTuple<T> = T extends readonly [infer H, ...infer R] ? [FromSchema<H>, ...SchemaTuple<R>] : [];
type SchemaOfType<T, S> =
  T extends "string" ? string :
  T extends "number" | "integer" ? number :
  T extends "boolean" ? boolean :
  T extends "null" ? null :
  T extends "array" ? (S extends { readonly prefixItems: infer P } ? SchemaTuple<P> : S extends { readonly items: infer I } ? FromSchema<I>[] : unknown[]) :
  T extends "object" ? SchemaObject<S> :
  unknown;
/**
 * The type a JSON Schema describes, for a schema written as a literal (the
 * subset actions.d.ts's converter reads: type, properties, required,
 * additionalProperties, items, prefixItems, enum, const, oneOf, anyOf;
 * anything else is unknown).
 */
type FromSchema<S> =
  S extends true ? unknown :
  S extends false ? never :
  S extends { readonly const: infer C } ? C :
  S extends { readonly enum: readonly (infer E)[] } ? E :
  S extends { readonly oneOf: readonly (infer U)[] } ? FromSchema<U> :
  S extends { readonly anyOf: readonly (infer U)[] } ? FromSchema<U> :
  S extends { readonly type: readonly (infer T)[] } ? SchemaOfType<T, S> :
  S extends { readonly type: infer T } ? SchemaOfType<T, S> :
  S extends { readonly properties: unknown } ? SchemaObject<S> :
  unknown;

/**
 * An action whose run gets the arguments its args schema describes, and
 * must return what its result schema describes when it declares one (no
 * `as const` needed). It returns its argument:
 *   add: defineAction({ requires: 'interact', args: { type: 'object', required: ['text'],
 *     properties: { text: { type: 'string' } } }, run(ctx, { text }) { … } })
 */
declare function defineAction<const S extends JsonSchema, const RS extends JsonSchema | undefined = undefined>(
  def: ActionDef<FromSchema<S>, RS extends JsonSchema ? FromSchema<RS> : unknown> & { args: S; result?: RS },
): ActionDef<FromSchema<S>, RS extends JsonSchema ? FromSchema<RS> : unknown> & { args: S; result?: RS };

interface HttpRequest {
  method: string;
  path: string;
  /** The URL path the mount matched, without a trailing slash. */
  base: string;
  /** The route's :params. */
  params: Record<string, string>;
  query: Record<string, string>;
  headers: Record<string, string>;
  body: string;
}
/** A route's answer: one of json, html, text, body or asset (or none: an empty body). Any value that is not an object is sent as JSON. */
interface HttpResult {
  status?: number;
  headers?: Record<string, string>;
  json?: unknown;
  html?: string;
  text?: string;
  body?: string;
  /** An uploaded file of the store bound at alias from, sent by the server. */
  asset?: { from: string; id: string };
}
type HttpAnswer = HttpResult | unknown[] | string | number | boolean | null;
interface RouteDef {
  /** view (the default), interact, admin, owner, or public. */
  level?: Level | "public";
  audience?: string;
  run(ctx: Ctx, req: HttpRequest): Awaitable<HttpAnswer>;
}
type Route = RouteDef | ((ctx: Ctx, req: HttpRequest) => Awaitable<HttpAnswer>);

/** One change of a commit. */
interface Change { kind: string; key: string; op: string; version?: number }
/** A commit of the store's log: what a reactor of this store's events receives. */
interface Commit {
  store: string;
  epoch: number;
  rev: number;
  at: number;
  principal: string;
  via: string;
  app?: string;
  summary?: string;
  changes: Change[];
}
/** A reactor of the store's log: "table:notes", "doc:inbox/*", …. */
type Reactor = (ctx: Ctx, event: Commit & Record<string, unknown>) => Awaitable<unknown>;
/** One change of a system log entry: before and after are JSON text. */
interface SystemChange { kind: string; key: string; op: string; before?: string; after?: string }
/** An entry of the system log (grants, invitations, policy, …): no store and no epoch. */
interface SystemEntry {
  rev: number;
  at: number;
  principal: string;
  via: string;
  summary?: string;
  changes?: SystemChange[];
}
/** A reactor of the system log: "system:<kind>" receives its entries. */
type SystemReactor = (ctx: Ctx, entry: SystemEntry) => Awaitable<unknown>;
/** Reactors by event: a "system:" key gets the system log's entries, any other key the store's commits. */
interface Reactors {
  [event: `system:${string}`]: SystemReactor;
  [event: string]: Reactor;
}

interface EveryDef {
  /** A cron spec ("0 3 * * *"). */
  cron?: string;
  /** Or an interval ("15m"). */
  every?: string;
  run(ctx: Ctx, data: unknown): Awaitable<unknown>;
}
type AlarmHandler = ((ctx: Ctx, data: any) => Awaitable<unknown>) | { run(ctx: Ctx, data: any): Awaitable<unknown> };

interface ActorDef {
  actions?: Record<string, Action>;
  /** Routes on the store's mounts: "GET /api/items/:id". */
  http?: Record<string, Route>;
  /** Reactions to log events, one turn each. */
  on?: Reactors;
  /** Recurring alarms. */
  every?: Record<string, EveryDef>;
  /** Handlers of one-off alarms set with use('alarm').at(). */
  alarms?: Record<string, AlarmHandler>;
  /** Runs once per store and version, after the migrations, in the activation transaction. */
  setup?(ctx: Ctx): unknown;
  /** A check after setup; throwing keeps the version from activating. */
  smoke?(ctx: Ctx): unknown;
}

/** Defines the actor; call it once, while the actor's entry file loads. */
declare function defineActor<D extends ActorDef>(def: D): D;

/**
 * The definition an app's contract asks for: actions typed from an
 * interface the page imports too (import type { Actions } from './api.ts').
 *   defineActor({ actions: { … } } satisfies ActorOf<Actions>)
 */
type ActorOf<A> = Omit<ActorDef, "actions"> & {
  actions: { [K in keyof A]: A[K] extends (args: infer P) => infer R ? Action<P, Awaited<R>> : never };
};

// ---- use() and require() -------------------------------------------------

/** The modules use() returns. modules.d.ts adds the Go modules this app may use. A module that may be absent is null then. */
interface SlopModules {
  sql: SqlModule;
  db: DbModule;
  files: FilesModule;
  alarm: AlarmModule;
  storage: StorageModule;
  time: TimeModule;
  log: LogModule;
  stores: StoresModule;
  /** null unless app.json lists origins in slop.fetch and the policy allows it. */
  fetch: FetchModule | null;
  /** null unless app.json lists names in slop.secrets and the policy allows it. */
  secrets: SecretsModule | null;
  room: RoomModule | null;
  /** null unless app.json declares sample, a model is configured, and the policy allows it. */
  sample: SampleModule | null;
  /** null unless app.json lists operations in slop.platform and the policy allows it. */
  platform: PlatformModule | null;
  /** null unless app.json declares agents and the policy allows it for some audience. */
  agents: AgentsModule | null;
}
/** The Go modules require() also returns (modules.d.ts fills it in). */
interface SlopRequire {}

declare function use<N extends keyof SlopModules>(name: N): SlopModules[N];
declare function require<N extends keyof SlopRequire>(name: N): SlopRequire[N];
/** The app's own files ("./lib/rows"), and packages app.json maps in slop.imports.actor. */
declare function require(name: string): any;
declare const module: { exports: any };
declare const exports: any;

declare const console: {
  log(...args: unknown[]): void;
  info(...args: unknown[]): void;
  warn(...args: unknown[]): void;
  error(...args: unknown[]): void;
  debug(...args: unknown[]): void;
};

// ---- the built-in modules -------------------------------------------------

/** The app's tables, in the turn's transaction. Integers past 2^53 arrive as strings. */
interface SqlModule {
  /** The rows; T says what they hold (unchecked: the query decides). */
  all<T = Row>(query: string, ...params: unknown[]): T[];
  one<T = Row>(query: string, ...params: unknown[]): T | null;
  run(query: string, ...params: unknown[]): { changes: number; lastRowid: number };
  /** Runs fn in a savepoint: a throw rolls back its writes. */
  transaction<T>(fn: () => T): T;
}

interface DocSnapshot<T = any> {
  exists: boolean;
  path: string;
  id: string;
  version: number;
  data(): T | undefined;
}
interface DocRef<T = any> {
  path: string;
  get(): DocSnapshot<T>;
  /** Replaces the body; returns the new version. */
  set(body: T): number;
  /** Merges fields into the body; returns the new version. */
  update(fields: Partial<T>): number;
  delete(): boolean;
}
type WhereOp = "==" | "!=" | "<" | "<=" | ">" | ">=" | "array-contains";
interface DocQuery<T = any> {
  where(field: string, op: WhereOp, value: unknown): DocQuery<T>;
  orderBy(field: string, dir?: "asc" | "desc"): DocQuery<T>;
  limit(n: number): DocQuery<T>;
  get(): { docs: DocSnapshot<T>[]; size: number; empty: boolean };
}
/** Documents: this store's, and others' through their aliases (read as the visitor). */
interface DbModule {
  doc<T = any>(path: string): DocRef<T>;
  collection<T = any>(path: string): DocQuery<T>;
}

interface FileInfo { zone?: string; path: string; sha256: string; size: number; type: string; rev?: number }
interface FilesModule {
  /** A file's text: of the tree (default) or assets, now or at a ref or snapshot. */
  text(path: string, opts?: { zone?: "tree" | "assets"; at?: string }): string;
  read(path: string, opts?: { zone?: "tree" | "assets"; at?: string }): ArrayBuffer;
  /** Writes a file (to assets unless zone says tree). */
  write(path: string, data: string | ArrayBuffer | Uint8Array, opts?: { zone?: "tree" | "assets"; type?: string }): FileInfo;
  list(prefix?: string, opts?: { zone?: "tree" | "assets" }): FileInfo[];
  /** Takes a snapshot of the tree; returns its number. */
  snapshot(opts?: { message?: string }): number;
}

interface AlarmModule {
  /** Fires alarms.<name> (or every.<name>) at time (ms) with data. */
  at(time: number, name: string, data?: unknown): void;
  every(name: string, spec: string): void;
  cancel(name: string): void;
  list(): { name: string; at: number; every: string | null; running: number }[];
}

interface TimeModule {
  now(): number;
  /** Ends the turn; the code after the await runs in a new one. */
  sleep(ms: number): Promise<void>;
}

interface LogModule {
  info(...args: unknown[]): void;
  warn(...args: unknown[]): void;
  error(...args: unknown[]): void;
  debug(...args: unknown[]): void;
}

/**
 * Another store, bound to this one under an alias. By default it is read
 * and called as the caller (the person behind the event, narrowed to that
 * store and to the binding's level); opened with {as: 'self'}, as this
 * store itself, with the grants made to store:<id>.
 */
interface StoreHandle {
  id: string;
  docs: {
    get<T = any>(path: string): DocSnapshot<T>;
    query<T = any>(coll: string, opts?: { filters?: { field: string; op: WhereOp; value: unknown }[]; order?: string; desc?: boolean; limit?: number }): DocSnapshot<T>[];
  };
  /** Its published files (main). */
  files: { text(path: string): string; list(): FileInfo[] };
  /** Its uploads, described (null unless the binding includes them). */
  assets: { get(id: string): { id: string; type: string; size: number; sha256: string } | null; list(): { id: string; type: string; size: number; sha256: string }[] } | null;
  /** Its latest rev. */
  rev(): number;
  log(after: number): Commit[];
  /**
   * Calls one of its actor's actions as the handle reads: the caller by
   * default (the target sees them, and they pay for its model calls), or
   * this store with {as: 'self'} (the target sees store:<id> and, as
   * ctx.visitor.cause, who made it call).
   */
  call(action: string, args?: unknown, opts?: { as?: 'self' }): Promise<unknown>;
}
interface StoresModule {
  open(alias: string, opts?: { as?: 'self' }): StoreHandle;
}

interface FetchResponse {
  status: number;
  ok: boolean;
  headers: Record<string, string>;
  text(): string;
  json(): any;
  base64(): string;
}
/** Outbound HTTP to the origins in app.json slop.fetch. */
type FetchModule = (url: string, init?: { method?: string; body?: string; headers?: Record<string, string> }) => Promise<FetchResponse>;

interface SecretsModule {
  /** A secret listed in app.json slop.secrets, or null when none is set. */
  get(name: string): string | null;
}

interface RoomModule {
  /** Sends data to the store's pages on topic, after the turn commits. */
  emit(topic: string, data?: unknown): void;
  peers(): Record<string, unknown>[];
}

interface SampleTool {
  name: string;
  description?: string;
  inputSchema?: Record<string, unknown>;
  execute(input: any): unknown;
}
interface SampleOptions {
  modelTier?: string;
  model?: string;
  effort?: string;
  maxTokens?: number;
  tools?: SampleTool[];
  [key: string]: unknown;
}
/** A language model, paid by the visitor (the store's owner for alarms and reactors). */
interface SampleModule {
  (input: unknown, opts?: SampleOptions): Promise<{ text: string; model: string; usage: { input: number; output: number } }>;
  /** The answer parsed as JSON. */
  json(input: unknown, opts?: SampleOptions): Promise<any>;
  allowed(): boolean;
  limits(): { allowed: boolean; budget?: number; used: number; remaining: number | null; source?: string };
}

/** Platform operations app.json lists in slop.platform, as the visitor; each takes its verb's arguments. */
interface PlatformModule {
  stores: { create(args: Record<string, unknown>): unknown };
  mounts: { set(args: Record<string, unknown>): unknown };
  grants: { set(args: Record<string, unknown>): unknown };
}

/** What use('agents').pair asks for: a delegate of the person in the page, for this store. */
interface AgentPairSpec {
  name: string;
  /** Only this store (the default). */
  stores?: string[];
  /** view or interact (default), at most the person's own level here. */
  level?: "view" | "interact";
  effects?: "read" | "write";
  /** 1 to 720 (default 24). */
  hours?: number;
  /** Model tokens it may spend in all; -1 (default): no cap of its own. */
  budget?: number;
  /** This app's claims about it; slop keeps them under the app's id and never reads them. */
  claims?: Record<string, unknown>;
}
/** An agent paired through this app, as the app sees it. */
interface PairedAgent {
  id: string; name: string; holder: "pairing" | "bearer"; stores: string[]; level: string; effects: string;
  budget: number; spent: number; createdAt: number; live: boolean; claims: unknown;
  expiresAt?: number; codeExpiresAt?: number; lastUsedAt?: number; revokedAt?: number;
  /** pair only: the code the agent exchanges once (slop auth pair <code>), within ten minutes. */
  code?: string;
}
/** Agents the person in the page pairs for themselves through this app (a session only; each pairing is confirmed by the person). */
interface AgentsModule {
  pair(spec: AgentPairSpec): PairedAgent;
  /** The agents this person paired through this app, newest first. */
  ls(): PairedAgent[];
  /** Revokes one of them (and every delegate made from it); the ids revoked. */
  revoke(id: string): string[];
}

interface StorageListOptions { start?: string; startAfter?: string; end?: string; prefix?: string; reverse?: boolean; limit?: number }
interface StorageTransaction {
  get<T = unknown>(key: string): Promise<T | undefined>;
  get<T = unknown>(keys: string[]): Promise<Map<string, T>>;
  put(key: string, value: unknown): Promise<void>;
  put(entries: Record<string, unknown>): Promise<void>;
  delete(key: string): Promise<boolean>;
  delete(keys: string[]): Promise<number>;
  list<T = unknown>(opts?: StorageListOptions): Promise<Map<string, T>>;
  rollback(): void;
  getAlarm(): Promise<number | null>;
  setAlarm(time: number | Date): Promise<void>;
  deleteAlarm(): Promise<void>;
}
interface SqlCursor extends Iterable<Row> {
  columnNames: string[];
  rowsRead: number;
  rowsWritten: number;
  next(): IteratorResult<Row>;
  toArray(): Row[];
  one(): Row;
  raw(): Iterable<unknown[]> & { next(): IteratorResult<unknown[]>; toArray(): unknown[][] };
}
/** Durable-Object-shaped storage over documents (storage/), SQL and the alarm named "alarm". Every promise is already settled. */
interface StorageModule {
  get<T = unknown>(key: string): Promise<T | undefined>;
  get<T = unknown>(keys: string[]): Promise<Map<string, T>>;
  put(key: string, value: unknown): Promise<void>;
  put(entries: Record<string, unknown>): Promise<void>;
  delete(key: string): Promise<boolean>;
  delete(keys: string[]): Promise<number>;
  list<T = unknown>(opts?: StorageListOptions): Promise<Map<string, T>>;
  deleteAll(): Promise<void>;
  transaction<T>(closure: (txn: StorageTransaction) => Awaitable<T>): Promise<T>;
  transactionSync<T>(fn: () => T): T;
  getAlarm(): Promise<number | null>;
  setAlarm(time: number | Date): Promise<void>;
  deleteAlarm(): Promise<void>;
  sync(): Promise<void>;
  kv: {
    get<T = unknown>(key: string): T | undefined;
    get<T = unknown>(keys: string[]): Map<string, T>;
    put(key: string, value: unknown): void;
    put(entries: Record<string, unknown>): void;
    delete(key: string): boolean;
    delete(keys: string[]): number;
    list<T = unknown>(opts?: StorageListOptions): [string, T][];
  };
  sql: { exec(query: string, ...bindings: unknown[]): SqlCursor };
}
