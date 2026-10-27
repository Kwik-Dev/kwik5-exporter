/**
 * exporter/protocol.ts — the pure half of the mailbox client (PROTOCOL.md v1).
 *
 * No UXP imports on purpose: everything here is decision logic, so it can be
 * tested in Node/Bun (dev/exporter-tests) and reasoned about without Photoshop.
 * The I/O lives in mailbox.ts, and the verb implementations in verbs.ts.
 *
 * The contract this file implements is kwik5-exporter/PROTOCOL.md. When it and
 * the CLI disagree, PROTOCOL.md wins and this file is wrong.
 */

export const PROTOCOL = 1;

/** How often the panel looks for work. The CLI's heartbeat freshness is 30 s. */
export const POLL_EVERY_MS = 500;
/** The heartbeat is rewritten on this cadence, which is the "connected" signal. */
export const HEARTBEAT_EVERY_MS = 1000;

/**
 * The localStorage key the client remembers its project root under.
 *
 * A plugin reload is a fresh JS context, so this is the only thing that survives
 * one — and it is what lets the client resume polling without the panel being
 * re-shown. Here rather than in client.ts so a test can pin it: renaming it would
 * silently lose the memory (the old key would just never be read again).
 */
export const ROOT_STORAGE_KEY = "kwik-exporter-root";

/** The id is a file name and a URL segment, so it may not contain a separator. */
export const ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/;

export interface Command {
  protocol: number;
  id: string;
  verb: string;
  args: Record<string, unknown>;
  enqueuedAt: string;
  deadline: string;
}

export interface Result {
  protocol: number;
  id: string;
  verb: string;
  ok: boolean;
  status: "done" | "error";
  log: string[];
  data: Record<string, unknown>;
  error: { code: string; message: string } | null;
  finishedAt: string;
}

/**
 * CATALOG is PROTOCOL.md §5, as names only.
 *
 * It is duplicated on purpose: it is the one list both repos must agree on, and
 * having it here (pure, no UXP) lets a test compare it against PROTOCOL.md and
 * the stub, and lets client.ts report at startup any verb this build cannot
 * answer (verbs.ts, coverageIssues).
 */
export const CATALOG = [
  "ping",
  "project.status",
  "project.open",
  "project.new",
  "project.show",
  "book.new",
  "book.select",
  "psd.scan",
  "history.list",
  "history.clear",
  "export.selections",
  "export.code",
  "export.images",
  "export.scenesIndex",
  "validate.layers",
  "groups.list",
  "groups.unmerge",
  "groups.cancel",
  "safeArea.create",
  "simulator.load",
] as const;

/** A command file is usable only if it is ours, well-named and not expired. */
export function isUsable(command: unknown, now: number = Date.now()): command is Command {
  if (!command || typeof command !== "object") return false;
  const c = command as Partial<Command>;
  if (c.protocol !== PROTOCOL) return false;
  if (typeof c.id !== "string" || !ID_PATTERN.test(c.id)) return false;
  if (typeof c.verb !== "string" || c.verb === "") return false;
  // The deadline must be there and readable. A command without one cannot be
  // judged (or swept) at all, and running something we cannot reason about is
  // worse than leaving it: the CLI writes one on every command.
  if (typeof c.deadline !== "string") return false;
  const at = Date.parse(c.deadline);
  if (Number.isNaN(at)) return false;
  // A command past its deadline is abandoned: the CLI has already given up and
  // reported a timeout, so running it would be work nobody asked for.
  if (at < now) return false;

  if (!c.args || typeof c.args !== "object" || Array.isArray(c.args)) return false;
  return true;
}

/**
 * selectNext picks the command to run: the oldest usable one.
 *
 * Ordering is by enqueuedAt rather than by file name, because the CLI's ids are
 * random hex and would sort meaninglessly. A command whose stamp is unreadable
 * sorts last rather than first, so a malformed file cannot jump the queue.
 */
export function selectNext(commands: unknown[], now: number = Date.now()): Command | null {
  const usable = commands.filter((c) => isUsable(c, now)) as Command[];
  if (usable.length === 0) return null;
  usable.sort((a, b) => orderKey(a) - orderKey(b));
  return usable[0];
}

function orderKey(command: Command): number {
  const at = Date.parse(command.enqueuedAt);
  return Number.isNaN(at) ? Number.MAX_SAFE_INTEGER : at;
}

/** okResult builds the §4.2 envelope for a verb that completed. */
export function okResult(
  command: Command,
  log: string[] = [],
  data: Record<string, unknown> = {},
): Result {
  return {
    protocol: PROTOCOL,
    id: command.id,
    verb: command.verb,
    ok: true,
    status: "done",
    log,
    data,
    error: null,
    finishedAt: new Date().toISOString(),
  };
}

/**
 * errorResult builds the envelope for a verb that failed.
 *
 * A failed verb is still a result file — never a missing one — so the caller
 * sees the panel's own message instead of waiting for its deadline.
 */
export function errorResult(
  command: Command,
  message: string,
  code = "plugin_error",
  log: string[] = [],
): Result {
  return {
    protocol: PROTOCOL,
    id: command.id,
    verb: command.verb,
    ok: false,
    status: "error",
    log,
    data: {},
    error: { code, message },
    finishedAt: new Date().toISOString(),
  };
}

/**
 * The heartbeat the CLI reads to decide whether the panel is polling (§2.4).
 *
 * No `pid`: UXP does not expose one, and a fabricated 0 would be a field the
 * contract calls meaningful with a value that is not. §2.4 shows `pid` as an
 * example, not a requirement.
 */
export function heartbeatPayload(plugin: string, photoshop: string, activeDocument = ""): Record<string, unknown> {
  const beat: Record<string, unknown> = {
    protocol: PROTOCOL,
    plugin,
    at: new Date().toISOString(),
  };
  // Only when known. An empty string in a documented field reads as a value
  // that failed, not as one that is absent.
  if (photoshop) beat.photoshop = photoshop;
  if (activeDocument) beat.activeDocument = activeDocument;
  return beat;
}

/**
 * The mailbox layout, so this side cannot drift from the CLI's (§2.1).
 *
 * The root is normalised to forward slashes: the CLI builds its side with the
 * platform separator, and on Windows a mix of the two is legal but confusing to
 * read in a log. UXP accepts either.
 */
export function mailboxPaths(root: string) {
  const normalised = trimSlashes(root).replace(/\\/g, "/");
  const dir = `${normalised}/.kwik/exporter`;
  return {
    dir,
    outbox: `${dir}/outbox`,
    inbox: `${dir}/inbox`,
    heartbeat: `${dir}/plugin.json`,
  };
}

function trimSlashes(path: string): string {
  return String(path || "").replace(/[/\\]+$/, "");
}

/** The CLI appends `.result.json` to the id (§2.3). */
export function resultFileName(id: string): string {
  return `${id}.result.json`;
}

// ---------------------------------------------------------------------------
// kwik.json — the last opened folders (config.ts)
// ---------------------------------------------------------------------------

/**
 * `kwik.json` lives in the plugin's own data folder (`plugin-data:/`), not in
 * the project, and not in the installed bundle.
 *
 * It exists so the panel and another process (the CLI, an agent, a script) can
 * agree on "the folders this user was last working in" without either of them
 * touching the other's storage: the panel writes it on every start and after
 * every command, and reads it at startup so a process that wrote it first can
 * hand over a working session that needs no folder picker.
 *
 * Deliberately *not* `kwikconfig.json`: that is the panel's per-psd-folder
 * `{output, ignored}` file and lives next to the pages.
 */
export const CONFIG_FILE = "kwik.json";

/** Bumped only when a field changes meaning; unknown versions still read. */
export const CONFIG_VERSION = 1;

export interface KwikConfig {
  version: number;
  updatedAt: string;
  /** project root — the one folder everything else is derived from */
  root: string;
  /** Photoshop folder (the one holding the .psd pages) */
  psdFolder: string;
  /** the book's name under Solar2D/App */
  book: string;
  /** Solar2D folder — usually `${root}/Solar2D/App/${book}`, but not assumed */
  bookFolder: string;
}

export function emptyConfig(): KwikConfig {
  return { version: CONFIG_VERSION, updatedAt: "", root: "", psdFolder: "", book: "", bookFolder: "" };
}

/**
 * configPathValue keeps only paths a `file:` URL can be built from.
 *
 * A relative path would resolve against Photoshop's working directory rather
 * than the project, so it is refused here instead of silently pointing
 * somewhere else. Trailing separators are stripped so two spellings of the same
 * folder compare equal.
 */
function configPathValue(value: unknown): string {
  if (typeof value !== "string") return "";
  const text = value.trim();
  if (!text || text.length > 4096 || text.indexOf("\0") !== -1) return "";
  if (!/^(\/|[A-Za-z]:[\\/]|\\\\)/.test(text)) return "";
  const trimmed = text.replace(/[/\\]+$/, "");
  return trimmed === "" ? text : trimmed;
}

function bookNameValue(value: unknown): string {
  if (typeof value !== "string") return "";
  const text = value.trim();
  if (!text || text.length > 255 || /[/\\]/.test(text)) return "";
  return text;
}

/**
 * parseConfig turns whatever is on disk into a usable config.
 *
 * Hand-written and other-process-written files are the expected input, so every
 * field is optional and anything unusable becomes "". Unknown keys are ignored
 * here (config.ts preserves them on write) and an unknown `version` is read
 * rather than refused: the fields we know keep their meaning, and refusing would
 * cost the user their session for a version bump that may not affect them.
 */
export function parseConfig(raw: unknown): KwikConfig {
  const config = emptyConfig();
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return config;

  const source = raw as Record<string, unknown>;
  const version = Number(source.version);
  if (Number.isFinite(version) && version > 0) config.version = version;
  if (typeof source.updatedAt === "string") config.updatedAt = source.updatedAt;

  config.root = configPathValue(source.root);
  config.psdFolder = configPathValue(source.psdFolder);
  config.bookFolder = configPathValue(source.bookFolder);
  config.book = bookNameValue(source.book);

  // A book folder names the book; allow the file to omit the redundant key.
  if (!config.book && config.bookFolder) {
    config.book = bookNameValue(String(config.bookFolder).split(/[/\\]/).pop() || "");
  }
  return config;
}

/**
 * applyConfig merges a patch into a config and stamps it.
 *
 * Every key in `patch` wins, including an empty string: clearing a folder has
 * to be expressible, and "leave it alone" is spelled by omitting the key.
 */
export function applyConfig(base: KwikConfig, patch: Partial<KwikConfig>): KwikConfig {
  const next: KwikConfig = { ...base };
  if (patch.version !== undefined) next.version = patch.version;
  if (patch.root !== undefined) next.root = configPathValue(patch.root);
  if (patch.psdFolder !== undefined) next.psdFolder = configPathValue(patch.psdFolder);
  if (patch.bookFolder !== undefined) next.bookFolder = configPathValue(patch.bookFolder);
  if (patch.book !== undefined) next.book = bookNameValue(patch.book);
  next.version = CONFIG_VERSION;
  next.updatedAt = new Date().toISOString();
  if (!next.book && next.bookFolder) {
    next.book = bookNameValue(String(next.bookFolder).split(/[/\\]/).pop() || "");
  }
  return next;
}

/**
 * configSignature compares configs by what they mean, not by `updatedAt`.
 *
 * Both the writer (does this need writing at all?) and the watcher (did anything
 * actually change?) use it, so a heartbeat that rewrites `updatedAt` cannot make
 * the panel look like it was reconfigured.
 */
export function configSignature(config: KwikConfig): string {
  return [config.root, config.psdFolder, config.bookFolder, config.book].join("\u0000");
}
