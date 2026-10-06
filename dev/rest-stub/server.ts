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
 */

const PROTOCOL = 1;
const PLUGIN_VERSION = "0.2.0-stub";
const PHOTOSHOP_VERSION = "25.9.0";
const PLUGIN_TTL_MS = 30_000;
const DEFAULT_WAIT_S = 25;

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
  // valid, so a plugin result for it is accepted rather than 404'd.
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

  // track registers an id as issued so that a plugin result for it is accepted.
  // `resolve` is null for fire-and-forget commands; `ttlMs` reclaims an entry
  // nothing ever answered.
  track(command: Command, resolve: ((r: Result) => void) | null, ttlMs: number): InFlight {
    const timer = setTimeout(() => this.inflight.delete(command.id), ttlMs);
    const flight: InFlight = { command, resolve, timer };
    this.inflight.set(command.id, flight);
    return flight;
  }
}

let options: Options;
const state = new State();

// ---------------------------------------------------------------------------
// dummy verb catalog (PROTOCOL.md §6)
// ---------------------------------------------------------------------------

type VerbFn = (args: Record<string, any>) => { log?: string[]; data: Record<string, unknown> };

const PSDS = [
  { name: "page01.psd", alias: "page01", selected: true },
  { name: "page02.psd", alias: "page02", selected: false },
  { name: "page03.psd", alias: "page03", selected: false },
];

const GROUPS = [
  { name: "GroupA", parent: "", selected: false },
  { name: "GroupA.SubA", parent: "GroupA", selected: true },
  { name: "GroupB", parent: "", selected: false },
];

const VERBS: Record<string, VerbFn> = {
  ping: () => ({
    log: ["pong"],
    data: { pong: true, photoshop: PHOTOSHOP_VERSION, documents: 1 },
  }),

  "project.status": () => ({
    data: {
      root: options.project,
      book: "book01",
      psds: PSDS,
      active_document: "page01.psd",
      connected: state.pluginConnected(),
    },
  }),

  "project.open": (a) => ({
    log: [`opened ${a.root}`],
    data: { root: String(a.root), book: "book01", psds: PSDS, history: [options.project] },
  }),

  "project.new": (a) => ({
    log: [`created ${a.book ?? "book"} (${a.orientation ?? "landscape"})`],
    data: { root: String(a.dest), book: String(a.book ?? "book") },
  }),

  "project.show": (a) => {
    const what = String(a.what ?? "root");
    const path =
      what === "book"
        ? `${options.project}/Solar2D/App/book01`
        : what === "psd"
          ? `${options.project}/Photoshop/book01`
          : options.project;
    return { log: [`revealed ${path}`], data: { path } };
  },

  "book.new": (a) => ({ log: [`created book ${a.name}`], data: { book: String(a.name) } }),
  "book.select": (a) => ({ log: [`selected ${a.path}`], data: { book: String(a.path) } }),
  "psd.scan": (a) => ({ log: [`${PSDS.length} psd in ${a.folder}`], data: { psds: PSDS } }),

  "history.list": () => ({ data: { entries: [options.project] } }),
  "history.clear": () => ({ log: ["history cleared"], data: { entries: [] } }),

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
    log: [`${a.selectionOnly ? "selection only" : "all layers"}`],
    data: { images: a.selectionOnly ? 1 : 12, files: ["assets/images/page01/bg.png"] },
  }),
  "export.scenesIndex": () => ({
    log: ["wrote index.lua and main.lua"],
    data: { index: "index.lua", main: "main.lua" },
  }),

  "validate.layers": () => ({
    log: ["12 layers checked, 1 issue"],
    data: {
      checked: 12,
      issues: [{ layer: "1 - BG", kind: "name", message: "layer names must be unique and lowercase" }],
    },
  }),

  "groups.list": () => ({ data: { groups: GROUPS } }),
  "groups.unmerge": (a) => ({ log: ["unmerged"], data: { groups: a.groups ?? [] } }),
  "groups.cancel": (a) => ({
    log: [`removed ${(a.groups ?? []).length} group(s)`],
    data: { groups: [], removed: (a.groups ?? []).length },
  }),

  "safeArea.create": (a) => ({
    log: [`created safe area ${a.width ?? 1920}x${a.height ?? 1280}`],
    data: { name: "__safe_area", bounds: { x: 0, y: 0, width: a.width ?? 1920, height: a.height ?? 1280 } },
  }),

  "simulator.load": (a) => ({
    log: ["launched Solar2D"],
    data: { launched: true, path: String(a.path ?? `${options.project}/Solar2D`) },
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
};

// ---------------------------------------------------------------------------
// helpers
// ---------------------------------------------------------------------------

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

function runVerb(verb: string, args: Record<string, any>): { log: string[]; data: Record<string, unknown> } {
  const fn = VERBS[verb];
  const out = fn(args);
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

const KNOWN_PATHS = new Set([
  "/exporter/health",
  "/exporter/state",
  "/exporter/next",
  "/exporter/result",
  "/exporter/enqueue",
]);

// ---------------------------------------------------------------------------
// routes
// ---------------------------------------------------------------------------

async function handleHealth(_req: Request): Promise<Response> {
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
    project: { root: options.project, book: "book01", active_document: "page01.psd" },
    queue: { pending: state.queue.length, in_flight: state.inflight.size, completed: state.completed },
  });
}

async function handleNext(url: URL): Promise<Response> {
  state.lastPollAt = Date.now();
  const waitS = Number(url.searchParams.get("wait") ?? DEFAULT_WAIT_S);
  const waitMs = Number.isFinite(waitS) && waitS > 0 ? waitS * 1000 : DEFAULT_WAIT_S * 1000;

  const immediate = state.queue.shift();
  if (immediate) return Response.json(immediate, { status: 200 });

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
  const id = String(body?.id ?? "");
  const flight = state.inflight.get(id);
  if (!id) return err("bad_request", "result is missing `id`");
  if (!flight) return err("unknown_id", `no command with id ${id}`, "the server may have timed it out", 404);

  if (flight.timer) clearTimeout(flight.timer);
  state.inflight.delete(id);
  state.completed++;
  flight.resolve?.({
    id,
    ok: body.ok !== false,
    log: Array.isArray(body.log) ? body.log.map(String) : [],
    data: body.data ?? {},
    error: body.error ?? null,
  });
  return Response.json({ protocol: PROTOCOL, id, accepted: true });
}

async function handleEnqueue(req: Request): Promise<Response> {
  let body: any;
  try {
    body = await req.json();
  } catch {
    return err("bad_request", "body is not valid JSON");
  }

  const verb = String(body?.verb ?? "");
  if (!verb) return err("bad_request", "enqueue is missing `verb`");
  if (!(verb in VERBS)) {
    return err("unknown_verb", `${verb} is not a verb`, `known verbs: ${Object.keys(VERBS).join(", ")}`);
  }

  const args = (body.args ?? {}) as Record<string, any>;
  if (typeof args !== "object" || Array.isArray(args)) {
    return err("bad_request", "`args` must be an object");
  }
  for (const field of REQUIRED[verb] ?? []) {
    if (args[field] === undefined || args[field] === null) {
      return err("bad_request", `${verb} requires args.${field}`);
    }
  }

  const id = body.id ? String(body.id) : state.nextId();
  const wait = Number(body.wait ?? 0);
  const deadline = new Date(Date.now() + (wait > 0 ? wait : 0) * 1000).toISOString();
  const command: Command = { protocol: PROTOCOL, id, verb, args, enqueuedAt: nowIso(), deadline };

  // fire and forget — the plugin picks it up when it polls next
  if (!(wait > 0)) {
    state.track(command, null, 10 * 60_000);
    state.queue.push(command);
    state.wake();
    if (options.synthetic) {
      scheduleSynthetic(command);
    }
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
    const flight = state.track(command, resolve, (wait + 60) * 1000);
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

  return Response.json({
    protocol: PROTOCOL,
    id: result.id,
    verb,
    ok: result.ok,
    status: result.ok ? "done" : (result.error?.code ?? "error"),
    duration_ms: options.synthetic ? options.latency : 0,
    log: result.log,
    data: result.data,
    error: result.error,
  });
}

function scheduleSynthetic(command: Command): void {
  setTimeout(() => {
    const flight = state.inflight.get(command.id);
    if (!flight) return; // a real client raced us, or it was fire-and-forget with no id
    if (flight.timer) clearTimeout(flight.timer);
    state.inflight.delete(command.id);
    state.completed++;
    flight.resolve?.(syntheticResult(command));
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
        return err("bad_request", `unknown path ${url.pathname}`, "endpoints live under /exporter/", 404);
      }
      if (!authorized(req, url)) {
        return err("unauthorized", "missing or wrong token", "Authorization: Bearer <token>", 401);
      }
      logRequest(req);

      if (!KNOWN_PATHS.has(url.pathname)) {
        return err("bad_request", `unknown path ${url.pathname}`, "endpoints live under /exporter/", 404);
      }

      if (url.pathname === "/exporter/health" && req.method === "GET") return handleHealth(req);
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
    if (options.discovery) await Bun.file(options.discovery).exists().then((e) => e && Bun.file(options.discovery!).delete());
    server.stop(true);
    process.exit(0);
  };
  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
}

main();
