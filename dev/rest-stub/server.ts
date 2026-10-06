#!/usr/bin/env bun
/**
 * dev/rest-stub/server.ts — a dependency-free stand-in for `kwik exporter serve`.
 *
 * It implements PROTOCOL.md v1 with **dummy data**, so the UXP plugin and the
 * CLI can be built and tested in parallel before either talks to Photoshop.
 *
 *   bun run dev/rest-stub/server.ts            # synthetic plugin, 60 ms latency
 *   bun run dev/rest-stub/server.ts --no-plugin  # manual: /next + /result drive it
 *   bun run dev/rest-stub/server.ts --help
 *
 * The synthetic plugin makes `POST /exporter/enqueue {wait>0}` resolve by itself
 * (that is what the .http verb tests use). `--no-plugin` turns it off so the
 * plugin-facing half of the protocol can be stepped manually.
 *
 * Stub-only fields (`stub`, `server.stub`) are NOT part of PROTOCOL.md and are
 * asserted only by http/05-stub.http.
 */

const PROTOCOL = 1;
const PLUGIN_VERSION = "0.1.0-stub";
const PHOTOSHOP_VERSION = "25.9.0";
const PLUGIN_TTL_MS = 30_000;
const NEXT_DEFAULT_WAIT_S = 25;
const FIRE_AND_FORGET_TTL_MS = 10 * 60_000;

// ---------------------------------------------------------------------------
// args
// ---------------------------------------------------------------------------

type Options = {
  port: number;
  host: string;
  token: string;
  project: string;
  latency: number;
  synthetic: boolean;
  discovery: string | null;
  quiet: boolean;
};

function parseArgs(argv: string[]): Options | null {
  const opts: Options = {
    port: 8790,
    host: "127.0.0.1",
    token: "",
    project: process.cwd(),
    latency: 60,
    synthetic: true,
    discovery: null,
    quiet: false,
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const next = () => argv[++i];
    switch (a) {
      case "--port": opts.port = Number(next()); break;
      case "--host": opts.host = String(next()); break;
      case "--token": opts.token = String(next()); break;
      case "--project": opts.project = String(next()); break;
      case "--latency": opts.latency = Number(next()); break;
      case "--discovery": opts.discovery = String(next()); break;
      case "--no-plugin": opts.synthetic = false; break;
      case "--quiet": opts.quiet = true; break;
      case "-h":
      case "--help": return null;
      default:
        if (a.startsWith("--")) {
          console.error(`stub: unknown flag ${a} (try --help)`);
          process.exit(2);
        }
    }
  }
  if (!opts.token) opts.token = crypto.randomUUID().replace(/-/g, "");
  return opts;
}

function usage(): void {
  console.log(`kwik exporter REST stub — PROTOCOL.md v1

  bun run dev/rest-stub/server.ts [options]

  --port <n>          listen port                     (default 8790)
  --host <addr>       bind address                    (default 127.0.0.1)
  --token <s>         bearer token                    (default: random, printed)
  --project <path>    project root reported by the API (default: cwd)
  --latency <ms>      synthetic plugin's answer delay  (default 60)
  --no-plugin         disable the synthetic plugin; drive /next + /result by hand
  --discovery <path>  also write the .kwik/exporter.json discovery file
  --quiet             banner only, no per-request log
`);
}

// ---------------------------------------------------------------------------
// state
// ---------------------------------------------------------------------------

type Command = {
  protocol: number;
  id: string;
  verb: string;
  args: Record<string, unknown>;
  enqueuedAt: string;
  deadline: string;
};

type Result = {
  id: string;
  ok: boolean;
  log: string[];
  data: Record<string, unknown>;
  error: { code: string; message: string } | null;
};

type InFlight = {
  command: Command;
  // null for a fire-and-forget command: nobody is blocked, but the id is still
  // live, so a plugin result for it is accepted rather than 404'd.
  resolve: ((r: Result) => void) | null;
  timer: ReturnType<typeof setTimeout> | null;
};

type Waiter = (cmd: Command | null) => void;

class State {
  startedAt = Date.now();
  seq = 0;
  queue: Command[] = [];
  waiters: Waiter[] = [];
  inflight = new Map<string, InFlight>();
  /** every id ever issued — ids are single-use (PROTOCOL.md §5.2). */
  issued = new Set<string>();
  lastPollAt: number | null = null;
  completed = 0;
  requests = 0;

  nextId(): string {
    return `cmd-${String(++this.seq).padStart(4, "0")}`;
  }

  serviceable(): boolean {
    return options.synthetic || this.pluginConnected();
  }

  pluginConnected(): boolean {
    return this.lastPollAt !== null && Date.now() - this.lastPollAt < PLUGIN_TTL_MS;
  }

  wake(): void {
    const cmd = this.queue.shift();
    if (cmd === undefined) return;
    const waiter = this.waiters.shift();
    if (waiter) waiter(cmd);
    else this.queue.unshift(cmd); // no waiter: leave it for the next poll
  }

  // track registers an id as live so that a plugin result for it is accepted.
  // `resolve` is null for fire-and-forget commands. `ttlMs > 0` reclaims an
  // entry nothing ever answered; the blocking path owns its own timeout instead.
  track(command: Command, resolve: ((r: Result) => void) | null, ttlMs: number): InFlight {
    const timer = ttlMs > 0 ? setTimeout(() => this.inflight.delete(command.id), ttlMs) : null;
    const flight: InFlight = { command, resolve, timer };
    this.inflight.set(command.id, flight);
    return flight;
  }

  // settle resolves and removes a flight exactly once; returns false if it was
  // already settled (a duplicate result, or a timeout that won the race).
  settle(id: string, result: Result): boolean {
    const flight = this.inflight.get(id);
    if (!flight) return false;
    if (flight.timer) clearTimeout(flight.timer);
    this.inflight.delete(id);
    this.completed++;
    flight.resolve?.(result);
    return true;
  }

  /** in synthetic mode nothing polls, so the synthetic answer must also dequeue. */
  dropFromQueue(id: string): void {
    const i = this.queue.findIndex((c) => c.id === id);
    if (i >= 0) this.queue.splice(i, 1);
  }
}

let options: Options;
const state = new State();

// ---------------------------------------------------------------------------
// dummy verb catalog (PROTOCOL.md §6)
// ---------------------------------------------------------------------------

type VerbFn = (args: Record<string, any>) => { log?: string[]; data: Record<string, unknown> };

const PSDS = [
  { name: "page01.psd", alias: "page01" },
  { name: "page02.psd", alias: "page02" },
  { name: "page03.psd", alias: "page03" },
];

const GROUPS = [
  { name: "GroupA", parent: "", selected: false },
  { name: "GroupA.SubA", parent: "GroupA", selected: true },
  { name: "GroupB", parent: "", selected: false },
];

const BOOK = "book01";

const VERBS: Record<string, VerbFn> = {
  ping: () => ({
    log: ["pong"],
    data: { pong: true, photoshop: PHOTOSHOP_VERSION, documents: 1 },
  }),

  "project.status": () => ({
    data: {
      root: options.project,
      book: BOOK,
      psds: PSDS,
      active_document: "page01.psd",
      connected: state.pluginConnected(),
    },
  }),

  "project.open": (a) => ({
    log: [`opened ${a.root}`],
    data: { root: String(a.root), book: BOOK, psds: PSDS, history: [options.project] },
  }),

  "project.new": (a) => ({
    log: [`created ${a.book ?? "book"} (${a.orientation ?? "landscape"})`],
    data: { root: String(a.dest), book: String(a.book ?? "book") },
  }),

  // `what` is root | book (PROTOCOL.md §6): the panel has no "show psd" action.
  "project.show": (a) => {
    const what = String(a.what ?? "root");
    const path =
      what === "book" ? `${options.project}/Solar2D/App/${BOOK}` : options.project;
    return { log: [`revealed ${path}`], data: { path } };
  },

  "book.new": (a) => ({ log: [`created book ${a.name}`], data: { book: String(a.name) } }),

  // returns the book id, not the path — same shape as book.new / project.open
  "book.select": (a) => {
    const path = String(a.path);
    const book = path.split("/").filter(Boolean).pop() ?? path;
    return { log: [`selected ${path}`], data: { book } };
  },

  "psd.scan": (a) => ({ log: [`${PSDS.length} psd in ${a.folder}`], data: { psds: PSDS } }),

  "history.list": () => ({ data: { entries: [options.project], count: 1 } }),
  "history.clear": () => ({ log: ["history cleared"], data: { entries: [], count: 0 } }),

  "export.selections": (a) => ({
    log: ["page01.psd: 12 layers", "wrote assets/images/page01/…"],
    data: {
      pages: ["page01"],
      images: a.images === false ? 0 : 12,
      thumbnails: a.thumbnails ? 1 : 0,
      files: ["components/page01/index.lua", "assets/images/page01/bg.png"],
    },
  }),
  "export.code": (a) => ({
    log: [`exported code for ${(a.psds ?? []).length || 1} psd`],
    data: { files: ["components/page01/index.lua", "components/page01/layers/bg.lua"] },
  }),
  "export.images": (a) => ({
    log: [a.selectionOnly ? "selection only" : "all layers"],
    data: { images: a.selectionOnly ? 1 : 12, files: ["assets/images/page01/bg.png"] },
  }),
  "export.scenesIndex": () => ({
    log: ["wrote index.lua and main.lua"],
    data: { index: "index.lua", main: "main.lua" },
  }),

  // takes no args; the handler renames/moves/fixes and returns void
  "validate.layers": () => ({
    log: ["12 layers checked"],
    data: {
      checked: 12,
      renamed: ["1 - BG"],
      moved: [],
      opacity_fixed: 1,
    },
  }),

  "groups.list": () => ({ data: { groups: GROUPS } }),
  "groups.unmerge": (a) => ({ log: ["unmerged"], data: { groups: a.groups ?? [] } }),
  "groups.cancel": (a) => ({
    log: [`removed ${(a.groups ?? []).length} group(s)`],
    data: { groups: [], removed: (a.groups ?? []).length },
  }),

  // takes no args; 1920x1280 is hard-coded and the layer name follows the document
  "safeArea.create": () => ({
    log: ["created safe area 1920x1280"],
    data: {
      name: "Safe Area 1920x1280 Landscape",
      bounds: { x: 0, y: 0, width: 1920, height: 1280 },
    },
  }),

  "simulator.load": (a) => ({
    log: ["launched Solar2D"],
    data: { launched: true, path: String(a.path) },
  }),
};

const REQUIRED: Record<string, string[]> = {
  "project.open": ["root"],
  "project.new": ["dest"],
  "book.new": ["name"],
  "book.select": ["path"],
  "psd.scan": ["folder"],
  "groups.unmerge": ["groups"],
  "groups.cancel": ["groups"],
  "simulator.load": ["path"],
};

/**
 * Fields PROTOCOL.md §6 documents as accepted-but-not-honoured. Rejecting them
 * would break a forward-compatible client, so they are allowed and ignored.
 */
const ADVISORY: Record<string, string[]> = {
  "export.selections": ["textRange"],
  "export.code": ["psds"],
  "export.images": ["psds"],
};

// ---------------------------------------------------------------------------
// helpers
// ---------------------------------------------------------------------------

const KNOWN_PATHS = new Set([
  "/exporter/health",
  "/exporter/state",
  "/exporter/next",
  "/exporter/result",
  "/exporter/enqueue",
]);

function nowIso(): string {
  return new Date().toISOString();
}

function err(code: string, message: string, hint?: string, status = 400): Response {
  return Response.json({ protocol: PROTOCOL, error: { code, message, ...(hint ? { hint } : {}) } }, { status });
}

function authorized(req: Request, url: URL): boolean {
  const header = req.headers.get("authorization") ?? "";
  const bearer = header.toLowerCase().startsWith("bearer ") ? header.slice(7).trim() : "";
  return bearer === options.token || url.searchParams.get("token") === options.token;
}

function logRequest(req: Request, extra = ""): void {
  if (options.quiet) return;
  state.requests++;
  console.log(`  ${String(state.requests).padStart(3)} ${req.method} ${new URL(req.url).pathname}${extra}`);
}

/** PROTOCOL.md §3: required in body-carrying requests; /health is exempt. */
function checkProtocol(body: any): Response | null {
  if (body?.protocol !== PROTOCOL) {
    return err(
      "protocol_mismatch",
      `expected protocol ${PROTOCOL}, got ${JSON.stringify(body?.protocol ?? null)}`,
      "GET /exporter/health reports the server's protocol without needing one",
    );
  }
  return null;
}

function runVerb(verb: string, args: Record<string, any>): { log: string[]; data: Record<string, unknown> } {
  const out = VERBS[verb](args);
  return { log: out.log ?? [], data: out.data ?? {} };
}

function syntheticResult(command: Command): Result {
  try {
    const out = runVerb(command.verb, command.args);
    return { id: command.id, ok: true, log: out.log, data: out.data, error: null };
  } catch (e) {
    return {
      id: command.id,
      ok: false,
      log: [],
      data: {},
      error: { code: "plugin_error", message: String((e as Error)?.message ?? e) },
    };
  }
}

/** §5.4: `status` is done|error|timeout — never the plugin's internal code. */
function statusOf(result: Result): "done" | "error" | "timeout" {
  if (result.ok) return "done";
  return result.error?.code === "timeout" ? "timeout" : "error";
}

function resultEnvelope(command: Command, result: Result, durationMs: number): Response {
  return Response.json({
    protocol: PROTOCOL,
    id: result.id,
    verb: command.verb,
    ok: result.ok,
    status: statusOf(result),
    duration_ms: durationMs,
    log: result.log,
    data: result.data,
    error: result.error,
  });
}

// ---------------------------------------------------------------------------
// routes
// ---------------------------------------------------------------------------

async function handleHealth(): Promise<Response> {
  return Response.json({
    protocol: PROTOCOL,
    plugin: PLUGIN_VERSION,
    photoshop: PHOTOSHOP_VERSION,
    project: options.project,
    connected: state.pluginConnected(),
    stub: true,
    capabilities: ["export", "validate", "groups", "safeArea"],
    verbs: Object.keys(VERBS),
  });
}

async function handleState(): Promise<Response> {
  return Response.json({
    protocol: PROTOCOL,
    server: {
      pid: process.pid,
      port: options.port,
      startedAt: new Date(state.startedAt).toISOString(),
      uptime_s: Math.round((Date.now() - state.startedAt) / 1000),
      stub: true,
    },
    photoshop: { running: true, plugin: PLUGIN_VERSION, photoshop: PHOTOSHOP_VERSION },
    panel: {
      connected: state.pluginConnected(),
      last_poll_s_ago: state.lastPollAt ? Math.round((Date.now() - state.lastPollAt) / 1000) : null,
    },
    project: { root: options.project, book: BOOK, active_document: "page01.psd" },
    queue: { pending: state.queue.length, in_flight: state.inflight.size, completed: state.completed },
  });
}

async function handleNext(url: URL): Promise<Response> {
  state.lastPollAt = Date.now();

  // §5.1: wait defaults to 25 s; 0 means "return immediately"
  const raw = url.searchParams.get("wait");
  const waitS = raw === null ? NEXT_DEFAULT_WAIT_S : Number(raw);
  if (!Number.isFinite(waitS) || waitS < 0) {
    return err("bad_request", `wait must be a non-negative number, got ${JSON.stringify(raw)}`);
  }
  const waitMs = waitS * 1000;

  const immediate = state.queue.shift();
  if (immediate) return Response.json(immediate, { status: 200 });
  if (waitMs === 0) return new Response(null, { status: 204 });

  const cmd = await new Promise<Command | null>((resolve) => {
    const timer = setTimeout(() => {
      const i = state.waiters.indexOf(waiter);
      if (i >= 0) state.waiters.splice(i, 1);
      resolve(null);
    }, waitMs);
    const waiter: Waiter = (c) => {
      clearTimeout(timer);
      resolve(c);
    };
    state.waiters.push(waiter);
  });

  if (!cmd) return new Response(null, { status: 204 });
  return Response.json(cmd, { status: 200 });
}

async function handleResult(req: Request): Promise<Response> {
  let body: any;
  try {
    body = await req.json();
  } catch {
    return err("bad_request", "body is not valid JSON");
  }
  const mismatch = checkProtocol(body);
  if (mismatch) return mismatch;

  const id = String(body?.id ?? "");
  if (!id) return err("bad_request", "result is missing `id`");
  if (!state.inflight.has(id)) {
    return err("unknown_id", `no live command with id ${id}`, "ids are single-use", 404);
  }

  const accepted = state.settle(id, {
    id,
    ok: body.ok !== false,
    log: Array.isArray(body.log) ? body.log.map(String) : [],
    data: body.data ?? {},
    error: body.error ?? null,
  });
  if (!accepted) {
    return err("unknown_id", `command ${id} was already answered`, "ids are single-use", 404);
  }
  return Response.json({ protocol: PROTOCOL, id, accepted: true });
}

async function handleEnqueue(req: Request): Promise<Response> {
  let body: any;
  try {
    body = await req.json();
  } catch {
    return err("bad_request", "body is not valid JSON");
  }
  const mismatch = checkProtocol(body);
  if (mismatch) return mismatch;

  const verb = String(body?.verb ?? "");
  if (!verb) return err("bad_request", "enqueue is missing `verb`");
  if (!(verb in VERBS)) {
    return err("unknown_verb", `${verb} is not a verb`, `known verbs: ${Object.keys(VERBS).join(", ")}`);
  }

  const args = (body.args ?? {}) as Record<string, any>;
  if (typeof args !== "object" || args === null || Array.isArray(args)) {
    return err("bad_request", "`args` must be an object");
  }
  for (const field of REQUIRED[verb] ?? []) {
    if (args[field] === undefined || args[field] === null) {
      return err("bad_request", `${verb} requires args.${field}`);
    }
  }
  // ADVISORY fields are allowed and ignored by design (PROTOCOL.md §6).
  void ADVISORY;

  const rawWait = body.wait;
  const wait = rawWait === undefined || rawWait === null ? 0 : Number(rawWait);
  if (!Number.isFinite(wait) || wait < 0) {
    return err("bad_request", `wait must be a non-negative number, got ${JSON.stringify(rawWait)}`);
  }

  const id = body.id ? String(body.id) : state.nextId();
  if (state.issued.has(id)) {
    return err("bad_request", `id ${id} was already issued`, "ids are single-use (PROTOCOL.md §5.2)");
  }
  state.issued.add(id);

  const deadline = new Date(Date.now() + wait * 1000).toISOString();
  const command: Command = { protocol: PROTOCOL, id, verb, args, enqueuedAt: nowIso(), deadline };

  // fire and forget — the plugin picks it up when it polls next
  if (wait === 0) {
    state.track(command, null, FIRE_AND_FORGET_TTL_MS);
    state.queue.push(command);
    state.wake();
    if (options.synthetic) scheduleSynthetic(command);
    return Response.json({ protocol: PROTOCOL, id, verb, status: "queued" }, { status: 202 });
  }

  // nothing can service it: fail fast instead of holding the caller for `wait`
  if (!state.serviceable()) {
    return err(
      "no_plugin",
      "no exporter plugin is connected",
      "open Photoshop and the Kwik Exporter panel, or start the stub with the synthetic plugin",
      409,
    );
  }

  const result = await new Promise<Result>((resolve) => {
    const flight = state.track(command, resolve, 0);
    flight.timer = setTimeout(() => {
      state.inflight.delete(id);
      resolve({
        id,
        ok: false,
        log: [],
        data: {},
        error: { code: "timeout", message: `the plugin did not answer within ${wait}s` },
      });
    }, wait * 1000);
    state.queue.push(command);
    state.wake();
    if (options.synthetic) scheduleSynthetic(command);
  });

  return resultEnvelope(command, result, Date.now() - Date.parse(command.enqueuedAt));
}

function scheduleSynthetic(command: Command): void {
  setTimeout(() => {
    if (!state.inflight.has(command.id)) return; // a real client raced us, or it timed out
    // synthetic mode has no poller, so the answer must also leave the queue
    state.dropFromQueue(command.id);
    state.settle(command.id, syntheticResult(command));
  }, options.latency);
}

// ---------------------------------------------------------------------------
// main
// ---------------------------------------------------------------------------

async function main(): Promise<void> {
  const parsed = parseArgs(process.argv.slice(2));
  if (!parsed) {
    usage();
    process.exit(0);
  }
  options = parsed;

  const server = Bun.serve({
    hostname: options.host,
    port: options.port,
    async fetch(req) {
      const url = new URL(req.url);
      if (req.method === "OPTIONS") return new Response(null, { status: 204 });
      if (!url.pathname.startsWith("/exporter/")) {
        return err("unknown_path", `no such path ${url.pathname}`, "endpoints live under /exporter/", 404);
      }
      if (!authorized(req, url)) {
        return err("unauthorized", "missing or wrong token", "Authorization: Bearer <token>", 401);
      }
      logRequest(req);

      if (!KNOWN_PATHS.has(url.pathname)) {
        return err("unknown_path", `no such path ${url.pathname}`, "endpoints live under /exporter/", 404);
      }

      if (url.pathname === "/exporter/health" && req.method === "GET") return handleHealth();
      if (url.pathname === "/exporter/state" && req.method === "GET") return handleState();
      if (url.pathname === "/exporter/next" && req.method === "GET") return handleNext(url);
      if (url.pathname === "/exporter/result" && req.method === "POST") return handleResult(req);
      if (url.pathname === "/exporter/enqueue" && req.method === "POST") return handleEnqueue(req);
      return err("method_not_allowed", `${req.method} ${url.pathname}`, undefined, 405);
    },
  });

  const mode = options.synthetic ? `synthetic plugin, ${options.latency} ms` : "manual (/next + /result)";
  console.log(`kwik exporter REST stub — protocol v1 (${mode})`);
  console.log(`  listen   http://${options.host}:${server.port}`);
  console.log(`  token    ${options.token}`);
  console.log(`  project  ${options.project}`);
  console.log(`  verbs    ${Object.keys(VERBS).length}`);
  if (options.discovery) {
    const payload = {
      protocol: PROTOCOL,
      host: options.host,
      port: server.port,
      token: options.token,
      pid: process.pid,
      project: options.project,
      startedAt: new Date(state.startedAt).toISOString(),
    };
    await Bun.write(options.discovery, `${JSON.stringify(payload, null, 2)}\n`);
    console.log(`  wrote    ${options.discovery}`);
  }

  const shutdown = async () => {
    if (options.discovery && (await Bun.file(options.discovery).exists())) {
      await Bun.file(options.discovery).delete();
    }
    server.stop(true);
    process.exit(0);
  };
  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
}

main();
