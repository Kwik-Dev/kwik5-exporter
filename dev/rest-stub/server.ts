#!/usr/bin/env bun
/**
 * dev/rest-stub/server.ts — stub for PROTOCOL.md v1.
 *
 * Serves the HTTP API layer (§3) and, with --mailbox, drives a real on-disk
 * mailbox (§2) through a simulated plugin — so both layers can be exercised with
 * no Photoshop and no kwik5-CLI.
 *
 *   bun run stub                                   # HTTP API, synthetic plugin
 *   bun run stub --mailbox /tmp/kwik-exporter      # …and real outbox/inbox files
 *   bun run stub --help
 *
 * The synthetic plugin answers each command itself after --latency ms. With
 * --mailbox the answer travels through the filesystem instead, which also
 * exercises the atomic-write and heartbeat paths the real plugin will use.
 *
 * Stub-only fields (`stub`, `stub.*`, the -stub versions) are NOT part of
 * PROTOCOL.md and are asserted only by http/05-stub.http.
 */

const PROTOCOL = 1;
const PLUGIN_VERSION = "0.1.0-stub";
const PHOTOSHOP_VERSION = "25.9.0";
const HEARTBEAT_FRESH_MS = 30_000;
const HEARTBEAT_EVERY_MS = 300;
const WATCH_EVERY_MS = 150;
const FIRE_AND_FORGET_TTL_MS = 10 * 60_000;

/** PROTOCOL.md §3.4: the id is a file name and a URL segment. */
const ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/;

// ---------------------------------------------------------------------------
// args
// ---------------------------------------------------------------------------

type Options = {
  port: number;
  host: string;
  project: string;
  mailbox: string | null;
  latency: number;
  quiet: boolean;
};

function parseArgs(argv: string[]): Options | null {
  const opts: Options = {
    port: 8790,
    host: "127.0.0.1",
    project: process.cwd(),
    mailbox: null,
    latency: 60,
    quiet: false,
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const next = () => argv[++i];
    switch (a) {
      case "--port": opts.port = Number(next()); break;
      case "--host": opts.host = String(next()); break;
      case "--project": opts.project = String(next()); break;
      case "--mailbox": opts.mailbox = String(next()); break;
      case "--latency": opts.latency = Number(next()); break;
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
  return opts;
}

function usage(): void {
  console.log(`kwik exporter stub — PROTOCOL.md v1

  bun run dev/rest-stub/server.ts [options]

  --port <n>          HTTP API port                    (default 8790)
  --host <addr>       bind address                     (default 127.0.0.1)
  --project <path>    project root reported by the API  (default: cwd)
  --mailbox <dir>     drive a real outbox/inbox mailbox instead of an
                      in-memory synthetic plugin
  --latency <ms>      synthetic plugin's answer delay    (default 60)
  --quiet             banner only, no per-request log
`);
}

// ---------------------------------------------------------------------------
// types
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
  protocol: number;
  id: string;
  verb: string;
  ok: boolean;
  status: "done" | "error" | "timeout";
  duration_ms: number;
  log: string[];
  data: Record<string, unknown>;
  error: { code: string; message: string } | null;
  finishedAt: string;
};

// ---------------------------------------------------------------------------
// dummy verb catalog (PROTOCOL.md §5)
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
  ping: () => ({ log: ["pong"], data: { pong: true, photoshop: PHOTOSHOP_VERSION, documents: 1 } }),

  "project.status": () => ({
    data: {
      root: options.project,
      book: BOOK,
      psds: PSDS,
      active_document: "page01.psd",
      connected: pluginConnected(),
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

  // `what` is root | book: the panel has no "show psd" action
  "project.show": (a) => {
    const what = String(a.what ?? "root");
    const path = what === "book" ? `${options.project}/Solar2D/App/${BOOK}` : options.project;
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

  "validate.layers": () => ({
    log: ["12 layers checked"],
    data: { checked: 12, renamed: ["1 - BG"], moved: [], opacity_fixed: 1 },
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
    data: { name: "Safe Area 1920x1280 Landscape", bounds: { x: 0, y: 0, width: 1920, height: 1280 } },
  }),

  "simulator.load": (a) => ({ log: ["launched Solar2D"], data: { launched: true, path: String(a.path) } }),
};

/** The §5 catalog as machine-readable metadata for GET /exporter/verbs. */
const ARG_SPEC: Record<string, { required?: string[]; advisory?: string[]; data: string[]; panel_action: string }> = {
  ping: { data: ["pong", "photoshop", "documents"], panel_action: "—" },
  "project.status": { data: ["root", "book", "psds", "active_document", "connected"], panel_action: "—" },
  "project.open": { required: ["root"], data: ["root", "book", "psds", "history"], panel_action: "Select Folder" },
  "project.new": { required: ["dest"], data: ["root", "book"], panel_action: "Settings ▸ Create" },
  "project.show": { data: ["path"], panel_action: "Show Folder" },
  "book.new": { required: ["name"], data: ["book"], panel_action: "New Book" },
  "book.select": { required: ["path"], data: ["book"], panel_action: "Select Book" },
  "psd.scan": { required: ["folder"], data: ["psds"], panel_action: "Select PSD" },
  "history.list": { data: ["entries", "count"], panel_action: "History tab" },
  "history.clear": { data: ["entries", "count"], panel_action: "—" },
  "export.selections": {
    advisory: ["textRange"],
    data: ["pages", "images", "thumbnails", "files"],
    panel_action: "Publish ▸ popup",
  },
  "export.code": { advisory: ["psds"], data: ["files"], panel_action: "Export Code" },
  "export.images": { advisory: ["psds"], data: ["images", "files"], panel_action: "Export Images" },
  "export.scenesIndex": { data: ["index", "main"], panel_action: "(implied by Publish)" },
  "validate.layers": { data: ["checked", "renamed", "moved", "opacity_fixed"], panel_action: "Validate Name & Opacity" },
  "groups.list": { data: ["groups"], panel_action: "Layer Groups ▸ Refresh" },
  "groups.unmerge": { required: ["groups"], data: ["groups"], panel_action: "Layer Groups ▸ Unmerge" },
  "groups.cancel": { required: ["groups"], data: ["groups", "removed"], panel_action: "Layer Groups ▸ Cancel" },
  "safeArea.create": { data: ["name", "bounds"], panel_action: "Tools ▸ Create Safe Area" },
  "simulator.load": { required: ["path"], data: ["launched", "path"], panel_action: "Load Simulator" },
};

// ---------------------------------------------------------------------------
// state
// ---------------------------------------------------------------------------

let options: Options;

const state = {
  startedAt: Date.now(),
  seq: 0,
  issued: new Set<string>(),
  results: new Map<string, Result>(),
  completed: 0,
  requests: 0,
  heartbeatAt: Date.now(),
};

function nextId(): string {
  return `cmd-${String(++state.seq).padStart(4, "0")}`;
}

/** §2.4: connected when the heartbeat is fresh. Always fresh in synthetic mode. */
function pluginConnected(): boolean {
  if (!options.mailbox) return true;
  return Date.now() - state.heartbeatAt < HEARTBEAT_FRESH_MS;
}

function heartbeatAgeS(): number {
  return Math.round((Date.now() - state.heartbeatAt) / 1000);
}

// ---------------------------------------------------------------------------
// mailbox (§2)
// ---------------------------------------------------------------------------

const paths = {
  root: "",
  outbox: "",
  inbox: "",
  heartbeat: "",
};

async function mailboxInit(dir: string): Promise<void> {
  paths.root = dir;
  paths.outbox = `${dir}/outbox`;
  paths.inbox = `${dir}/inbox`;
  paths.heartbeat = `${dir}/plugin.json`;
  for (const p of [dir, paths.outbox, paths.inbox]) {
    await Bun.write(`${p}/.keep`, "");
  }
  await writeHeartbeat();
  startWatcher();
}

/** atomic: write a temp sibling, then rename (§2.5) */
async function writeAtomic(path: string, value: unknown): Promise<void> {
  await Bun.write(`${path}.tmp`, `${JSON.stringify(value, null, 2)}\n`);
  await Bun.write(path, Bun.file(`${path}.tmp`));
  await Bun.file(`${path}.tmp`).delete().catch(() => {});
}

async function writeHeartbeat(): Promise<void> {
  if (!options.mailbox) return;
  state.heartbeatAt = Date.now();
  await writeAtomic(paths.heartbeat, {
    protocol: PROTOCOL,
    plugin: PLUGIN_VERSION,
    photoshop: PHOTOSHOP_VERSION,
    pid: process.pid,
    activeDocument: "page01.psd",
    at: new Date().toISOString(),
    stub: true,
  });
}

async function listJson(dir: string): Promise<string[]> {
  try {
    const entries = await Array.fromAsync(new Bun.Glob("*.json").scan(dir));
    return entries.sort();
  } catch {
    return [];
  }
}

/** §2.6: how many outbox entries are past their deadline and unanswered. */
async function staleCount(): Promise<number> {
  if (!options.mailbox) return 0;
  const names = await listJson(paths.outbox);
  let stale = 0;
  for (const name of names) {
    const cmd = (await Bun.file(`${paths.outbox}/${name}`).json()) as Command;
    if (Date.parse(cmd.deadline) < Date.now()) stale++;
  }
  return stale;
}

/**
 * The simulated plugin: consumes the oldest outbox entry, writes its result,
 * deletes the command, and keeps the heartbeat warm (§2.5).
 */
function startWatcher(): void {
  setInterval(async () => {
    try {
      const names = await listJson(paths.outbox);
      if (names.length > 0) {
        const file = `${paths.outbox}/${names[0]}`;
        const cmd = (await Bun.file(file).json()) as Command;
        const result = runCommand(cmd);
        await writeAtomic(`${paths.inbox}/${cmd.id}.result.json`, result);
        await Bun.file(file).delete();
        state.completed++;
        state.results.set(cmd.id, result);
        setTimeout(() => state.results.delete(cmd.id), FIRE_AND_FORGET_TTL_MS);
      }
      await writeHeartbeat();
    } catch (e) {
      console.error(`stub: watcher error: ${String(e)}`);
    }
  }, WATCH_EVERY_MS);
}

async function waitForResult(id: string, waitMs: number): Promise<Result | null> {
  const deadline = Date.now() + waitMs;
  while (Date.now() < deadline) {
    const cached = state.results.get(id);
    if (cached) return cached;
    if (options.mailbox) {
      const file = Bun.file(`${paths.inbox}/${id}.result.json`);
      if (await file.exists()) {
        const result = (await file.json()) as Result;
        state.results.set(id, result);
        return result;
      }
    }
    await new Promise((r) => setTimeout(r, 25));
  }
  return state.results.get(id) ?? null;
}

// ---------------------------------------------------------------------------
// command execution (the stub's "Photoshop work")
// ---------------------------------------------------------------------------

function runCommand(command: Command, startedAt = Date.now()): Result {
  const started = startedAt;
  try {
    const out = VERBS[command.verb](command.args);
    return {
      protocol: PROTOCOL,
      id: command.id,
      verb: command.verb,
      ok: true,
      status: "done",
      duration_ms: options.latency || Date.now() - started,
      log: out.log ?? [],
      data: out.data ?? {},
      error: null,
      finishedAt: new Date().toISOString(),
    };
  } catch (e) {
    return {
      protocol: PROTOCOL,
      id: command.id,
      verb: command.verb,
      ok: false,
      status: "error",
      duration_ms: Date.now() - started,
      log: [],
      data: {},
      error: { code: "plugin_error", message: String((e as Error)?.message ?? e) },
      finishedAt: new Date().toISOString(),
    };
  }
}

// ---------------------------------------------------------------------------
// HTTP helpers
// ---------------------------------------------------------------------------

function err(code: string, message: string, hint?: string, status = 400): Response {
  return Response.json({ protocol: PROTOCOL, error: { code, message, ...(hint ? { hint } : {}) } }, { status });
}

function logRequest(req: Request): void {
  if (options.quiet) return;
  state.requests++;
  console.log(`  ${String(state.requests).padStart(3)} ${req.method} ${new URL(req.url).pathname}`);
}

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

// ---------------------------------------------------------------------------
// routes (§3)
// ---------------------------------------------------------------------------

async function handleHealth(): Promise<Response> {
  return Response.json({
    protocol: PROTOCOL,
    cli: "0.0.0-stub",
    project: options.project,
    transport: options.mailbox ? "file" : "synthetic",
    stub: true,
  });
}

async function handleStatus(): Promise<Response> {
  return Response.json({
    protocol: PROTOCOL,
    transport: options.mailbox ? "file" : "synthetic",
    project: { root: options.project, book: BOOK, active_document: "page01.psd" },
    plugin: {
      connected: pluginConnected(),
      plugin: PLUGIN_VERSION,
      photoshop: PHOTOSHOP_VERSION,
      heartbeat_age_s: heartbeatAgeS(),
    },
    queue: {
      outbox: options.mailbox ? (await listJson(paths.outbox)).length : 0,
      inbox: options.mailbox ? (await listJson(paths.inbox)).length : 0,
      stale: await staleCount(),
      completed: state.completed,
    },
    photoshop: { running: true },
    stub: true,
  });
}

async function handleVerbs(): Promise<Response> {
  const verbs = Object.keys(VERBS).map((verb) => {
    const spec = ARG_SPEC[verb];
    const args: Record<string, unknown> = {};
    for (const a of spec.required ?? []) args[a] = { type: "any", required: true };
    for (const a of spec.advisory ?? []) args[a] = { type: "any", required: false, advisory: true };
    return { verb, args, data: spec.data, panel_action: spec.panel_action };
  });
  return Response.json({ protocol: PROTOCOL, verbs });
}

async function handleResult(url: URL): Promise<Response> {
  const id = url.pathname.slice("/exporter/result/".length);
  if (!id || !ID_PATTERN.test(id)) return err("bad_request", "result requires a valid id");
  const result = state.results.get(id);
  if (!result) {
    return err("unknown_id", `no stored result for ${id}`, "results are reaped after they are read", 404);
  }
  state.results.delete(id);
  return Response.json(result);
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
  for (const field of ARG_SPEC[verb].required ?? []) {
    if (args[field] === undefined || args[field] === null) {
      return err("bad_request", `${verb} requires args.${field}`);
    }
  }

  const rawWait = body.wait;
  const wait = rawWait === undefined || rawWait === null ? 0 : Number(rawWait);
  if (!Number.isFinite(wait) || wait < 0) {
    return err("bad_request", `wait must be a non-negative number, got ${JSON.stringify(rawWait)}`);
  }

  const id = body.id ? String(body.id) : nextId();
  if (!ID_PATTERN.test(id)) {
    return err("bad_request", "id may contain only letters, digits, dot, underscore and hyphen");
  }
  if (state.issued.has(id)) {
    return err("bad_request", `id ${id} was already issued`, "ids are single-use");
  }
  state.issued.add(id);

  const command: Command = {
    protocol: PROTOCOL,
    id,
    verb,
    args,
    enqueuedAt: new Date().toISOString(),
    deadline: new Date(Date.now() + wait * 1000).toISOString(),
  };

  // fire and forget: the command is written and left for the plugin
  if (wait === 0) {
    if (options.mailbox) await writeAtomic(`${paths.outbox}/${id}.json`, command);
    else {
      state.results.set(id, runCommand(command));
      setTimeout(() => state.results.delete(id), FIRE_AND_FORGET_TTL_MS);
    }
    return Response.json({ protocol: PROTOCOL, id, verb, status: "queued" }, { status: 202 });
  }

  // nothing can service it: fail fast instead of holding the caller for `wait`
  if (!pluginConnected()) {
    return err(
      "no_plugin",
      "no exporter plugin is connected",
      "open Photoshop and the Kwik Exporter panel (its heartbeat is stale), or drop --mailbox on the stub",
      409,
    );
  }

  const command2 = { ...command, deadline: new Date(Date.now() + wait * 1000).toISOString() };
  if (options.mailbox) {
    await writeAtomic(`${paths.outbox}/${id}.json`, command2);
  } else {
    setTimeout(() => {
      state.completed++;
      state.results.set(id, runCommand(command2));
    }, options.latency);
  }

  const result = await waitForResult(id, wait * 1000);
  if (!result) {
    return Response.json({
      protocol: PROTOCOL,
      id,
      verb,
      ok: false,
      status: "timeout",
      duration_ms: wait * 1000,
      log: [],
      data: {},
      error: { code: "timeout", message: `the plugin did not answer within ${wait}s` },
    });
  }
  return Response.json(result);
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
  if (options.mailbox) await mailboxInit(options.mailbox);

  const server = Bun.serve({
    hostname: options.host,
    port: options.port,
    async fetch(req) {
      const url = new URL(req.url);
      if (req.method === "OPTIONS") return new Response(null, { status: 204 });
      if (!url.pathname.startsWith("/exporter/")) {
        return err("unknown_path", `no such path ${url.pathname}`, "endpoints live under /exporter/", 404);
      }
      logRequest(req);

      if (url.pathname === "/exporter/health" && req.method === "GET") return handleHealth();
      if (url.pathname === "/exporter/status" && req.method === "GET") return handleStatus();
      if (url.pathname === "/exporter/verbs" && req.method === "GET") return handleVerbs();
      if (url.pathname === "/exporter/enqueue" && req.method === "POST") return handleEnqueue(req);
      if (url.pathname.startsWith("/exporter/result/") && req.method === "GET") return handleResult(url);

      if (["/exporter/health", "/exporter/status", "/exporter/verbs", "/exporter/enqueue"].includes(url.pathname)) {
        return err("method_not_allowed", `${req.method} ${url.pathname}`, undefined, 405);
      }
      return err("unknown_path", `no such path ${url.pathname}`, "endpoints live under /exporter/", 404);
    },
  });

  console.log(`kwik exporter stub — protocol v1 (${options.mailbox ? `mailbox ${options.mailbox}` : "synthetic plugin"})`);
  console.log(`  listen   http://${options.host}:${server.port}`);
  console.log(`  project  ${options.project}`);
  console.log(`  verbs    ${Object.keys(VERBS).length}`);
  if (!options.mailbox) console.log(`  latency  ${options.latency} ms`);
}

main();
