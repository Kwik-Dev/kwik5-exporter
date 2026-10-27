/**
 * exporter/client.ts — the poll loop that makes the panel drivable
 * (PROTOCOL.md §2.4–§2.5).
 *
 * Two independent timers, because they answer different questions:
 *
 *  - the heartbeat says "a panel is here", and must keep beating even when the
 *    queue is empty — it is the only thing `kwik exporter status` can see;
 *  - the poll picks up work.
 *
 * A verb runs on the poll tick and blocks it: this is Photoshop's main thread,
 * and the handlers assume they own it. That is exactly why the CLI waits for a
 * result file instead of expecting a reply from a server.
 */

import {
  HEARTBEAT_EVERY_MS,
  POLL_EVERY_MS,
  ROOT_STORAGE_KEY,
  KwikConfig,
  CONFIG_VERSION,
  configSignature,
  errorResult,
  heartbeatPayload,
  okResult,
  selectNext,
} from "./protocol";
import { ensureMailbox, entryOrNull, readCommands, removeCommand, writeHeartbeat, writeResult } from "./mailbox";
import { configPath, readConfig, saveConfig } from "./config";
import { activeDocumentName, coverageIssues, emptySession, execute, photoshopVersion, resolveSession, Session } from "./verbs";

// From the shipped manifest rather than a literal, so the version the CLI
// compares (PROTOCOL.md §7) cannot drift from the one in the bundle.
const manifest = require("../../plugin/manifest.json");
export const PLUGIN_VERSION: string = String(manifest.version || "");

export interface ExporterEvents {
  onCommand?: (verb: string, id: string) => void;
  onResult?: (verb: string, ok: boolean, message?: string) => void;
  /**
   * The folders the client is now working with — after a start(), or after
   * kwik.json was changed by another process. The panel uses it to put its own
   * React state on the same folders, so the UI does not say "please set a
   * folder" while exports are already running fine.
   */
  onConfig?: (session: Session) => void;
}

let pollTimer: ReturnType<typeof setInterval> | null = null;
let beatTimer: ReturnType<typeof setInterval> | null = null;
let configTimer: ReturnType<typeof setInterval> | null = null;
let session: Session = emptySession();
let polling = false;
let beating = false;
let events: ExporterEvents = {};

/**
 * How often kwik.json is re-read for changes made by another process.
 *
 * Two seconds is a compromise: fast enough that a CLI which just opened a
 * project is honoured before the user can click anything, slow enough that an
 * idle panel is not reading a file on every poll tick.
 */
const CONFIG_WATCH_MS = 2000;
/** The signature of the config as last read or written, to spot real changes. */
let seenConfig = "";
/** One line on the console naming kwik.json, for whoever has to find it. */
let announcedConfig = false;

/**
 * generation invalidates an in-flight start().
 *
 * start() awaits twice before it owns the timers, and the panel re-runs the
 * effect when the project folder changes — so a stale start must not install
 * intervals on top of the new one, or they are never cleared.
 */
let generation = 0;

/**
 * Where the client remembers the root it is polling.
 *
 * This has to survive a plugin reload, and a reload is a fresh JS context, so it
 * goes in localStorage — the same place the panel keeps its own folder tokens.
 * The key itself lives in protocol.ts so a test can pin it.
 */
function persistRoot(root: string): void {
  if (!root) return;
  try {
    localStorage.setItem(ROOT_STORAGE_KEY, root);
  } catch (e) {
    // Storage can be unavailable; losing the memory is not worth failing over.
    console.warn("exporter: cannot remember the project root", e);
  }
}

function persistedRoot(): string {
  try {
    return localStorage.getItem(ROOT_STORAGE_KEY) || "";
  } catch (_) {
    return "";
  }
}

/** running() -> true while the poll loop is installed. */
export function running(): boolean {
  return pollTimer !== null;
}

/** currentSession() -> a copy of what the client resolved from the project root. */
export function currentSession(): Session {
  return { ...session };
}

/**
 * start(root, opts) — begin polling `root`'s mailbox.
 *
 * Safe to call again (for example when the user picks a different project): any
 * previous loop is stopped first, so two panels never race for one command.
 */
export async function start(root: string, opts: ExporterEvents = {}): Promise<void> {
  stop();
  const mine = ++generation;
  events = opts;
  session = emptySession();

  if (root) {
    try {
      await resolveSession(root, session);
    } catch (e) {
      console.warn("exporter: cannot resolve the project root", e);
      session.root = root;
    }
  }

  // A newer start() (or a stop()) won while we were resolving: install nothing.
  if (mine !== generation) return;

  // Take another process's psd/book choice for this same root before writing
  // anything back, so resolving the session cannot quietly undo it.
  await adopt(session);
  // Both of those awaited file I/O, so this start may have been superseded.
  if (mine !== generation) return;

  // Committed to this root, so remember it: this is what a reload resumes, and
  // (for kwik.json) what another process reads to learn where we are.
  await remember(session);
  if (!announcedConfig) {
    announcedConfig = true;
    // Printed once: the file's location is keyed by host version and install
    // channel, so it is not something a user (or a script author) can guess.
    configPath()
      .then((path) => console.log("exporter: last opened folders are in", path))
      .catch(() => console.log("exporter: this host has no plugin data folder; folders stay in localStorage"));
  }

  // Fail loudly in the console if this build cannot answer a verb the contract
  // lists: the CLI would otherwise just time out with no explanation.
  const missing = coverageIssues();
  if (missing.length > 0) {
    console.warn("exporter: this build cannot answer", missing.join(", "));
  }

  // Beat once immediately, so `kwik exporter status` is useful the moment the
  // panel opens rather than a second later.
  await beat();
  if (mine !== generation) return;

  beatTimer = setInterval(() => void beat(), HEARTBEAT_EVERY_MS);
  pollTimer = setInterval(() => void poll(), POLL_EVERY_MS);
  configTimer = setInterval(() => void watchConfig(), CONFIG_WATCH_MS);

  // The panel's UI starts on whatever its own tokens held; tell it what the
  // client actually resolved, which may be kwik.json's answer instead.
  events.onConfig?.({ ...session });
}

/**
 * watchConfig — follow kwik.json when another process rewrites it.
 *
 * This is the "work immediately" half of the handshake: a CLI run or an agent
 * can write {"root": …} while Photoshop sits open, and the panel is on that
 * project before the user touches it — no reload, no picker.
 *
 * A different root restarts the loop (the mailbox moves with the project); the
 * same root with different folders is just a session update. A verb in flight
 * defers the check: it owns the session until it finishes, and restarting under
 * it would move the mailbox out from under a command that is already running.
 */
async function watchConfig(): Promise<void> {
  if (polling) return;

  const config = await readConfig();
  if (!config) return;
  if (configSignature(config) === seenConfig) return;

  if (config.root && config.root !== session.root) {
    seenConfig = configSignature(config);
    await start(config.root, events);
    return;
  }

  await adopt(session);
  await remember(session);
  events.onConfig?.({ ...session });
}

/**
 * stop() — tear the timers down.
 *
 * It deliberately does NOT clear `polling`/`beating`: those guards belong to the
 * task that set them, and clearing a poll's guard while it is still executing a
 * verb would let the next start() pick up the same command file — which is still
 * in the outbox until that verb finishes — and run it a second time. The
 * in-flight task clears its own guard in its `finally`.
 */
export function stop(): void {
  generation++;
  if (pollTimer !== null) clearInterval(pollTimer);
  if (beatTimer !== null) clearInterval(beatTimer);
  if (configTimer !== null) clearInterval(configTimer);
  pollTimer = null;
  beatTimer = null;
  configTimer = null;
}

/** setRoot(root) — point an already-running client at a different project. */
export async function setRoot(root: string): Promise<void> {
  session = emptySession();
  if (root) await resolveSession(root, session);
  await remember(session);
}

/**
 * remember — persist the session where the next load will find it.
 *
 * Two places, on purpose. localStorage is the pre-kwik.json memory and stays the
 * fallback for a build that has not learned the file yet; kwik.json is the one
 * another process can read *and write*, and it carries the psd and book folders
 * too — which is what makes a reload land on the same folders instead of
 * re-deriving them from the manifest.
 *
 * The write is skipped when nothing about the folders changed: this runs after
 * every command, and a command that only exported a page should not touch the
 * file at all.
 */
async function remember(current: Session): Promise<void> {
  persistRoot(current.root);
  const next: KwikConfig = {
    version: CONFIG_VERSION,
    updatedAt: "",
    root: current.root,
    psdFolder: current.psdFolder ? current.psdFolder.nativePath : "",
    book: current.book,
    bookFolder: current.bookFolder ? current.bookFolder.nativePath : "",
  };
  if (configSignature(next) === seenConfig) return;

  const saved = await saveConfig(next);
  // Only trust the memory once the write actually landed: on failure this stays
  // stale so the next command tries again instead of assuming it stuck.
  if (saved) seenConfig = configSignature(saved);
}

/**
 * adopt — take the folders kwik.json holds for this root, if it holds any.
 *
 * Applied when the root matches, because that is the only case where another
 * process's psd/book choice refers to the project this session is on. A path
 * that no longer exists is ignored (the derived folder stays) rather than being
 * trusted into an entry that would throw on first use.
 */
async function adopt(current: Session): Promise<void> {
  const config = await readConfig();
  if (!config || !config.root || config.root !== current.root) {
    seenConfig = config ? configSignature(config) : "";
    return;
  }

  if (config.psdFolder) {
    const entry = await entryOrNull(config.psdFolder);
    if (entry && entry.isFolder) current.psdFolder = entry;
  }
  if (config.bookFolder) {
    const entry = await entryOrNull(config.bookFolder);
    if (entry && entry.isFolder) {
      current.bookFolder = entry;
      current.book = entry.name;
    }
  } else if (config.book) {
    current.book = config.book;
  }
  seenConfig = configSignature(config);
}

async function beat(): Promise<void> {
  if (beating || !session.root) return;
  beating = true;
  try {
    const { dir } = await ensureMailbox(session.root);
    await writeHeartbeat(dir, heartbeatPayload(PLUGIN_VERSION, photoshopVersion(), activeDocumentName()));
  } catch (e) {
    console.warn("exporter: heartbeat failed", e);
  } finally {
    beating = false;
  }
}

/**
 * pollOnce() — look for one command and run it.
 *
 * Exported for the panel's console. It is NOT usable from a headless test: this
 * module imports mailbox.ts, which requires uxp at load time, so the file I/O the
 * ordering rule depends on can only be exercised inside Photoshop (see
 * docs/EXPORTER-TESTING.md in kwik5-CLI).
 *
 * Ordering is the contract: the result is durable before the command disappears
 * (§2.5), and a command past its deadline is skipped because the CLI has already
 * reported that timeout.
 */
export async function pollOnce(now: number = Date.now()): Promise<string | null> {
  if (!session.root || polling) return null;
  polling = true;
  try {
    const { outbox, inbox } = await ensureMailbox(session.root);
    const command = selectNext(await readCommands(outbox), now);
    if (!command) return null;

    events.onCommand?.(command.verb, command.id);

    let result;
    try {
      const out = await execute(command.verb, command.args as Record<string, any>, session);
      result = okResult(command, out.log ?? [], out.data ?? {});
    } catch (e: any) {
      // A failed verb is still a result: the caller gets the panel's message
      // instead of waiting out its own deadline.
      result = errorResult(command, String(e?.message ?? e));
    }

    await writeResult(inbox, result);
    await removeCommand(outbox, command.id);

    // A command may have moved the session (project.open, psd.scan, book.select),
    // and that is where the user was working — so a reload should come back here,
    // not to whatever the panel's own folder picker last held. This is also what
    // an outside process reads to find the folders the panel is now using.
    await remember(session);

    events.onResult?.(command.verb, result.ok, result.error?.message);
    return command.id;
  } catch (e) {
    console.warn("exporter: poll failed", e);
    return null;
  } finally {
    polling = false;
  }
}

async function poll(): Promise<void> {
  await pollOnce();
}

/**
 * startFromPersisted() — resume polling from the remembered root.
 *
 * A UDT reload destroys and re-creates the plugin without necessarily re-showing
 * the panel, and the panel used to be the only place the client's root came
 * from — so a reload left the plugin loaded, silent, and looking broken. There is
 * no UXP refresh entrypoint to hook (Photoshop defines no custom entrypoints), so
 * the plugin lifecycle is the hook instead:
 *
 *   plugin.create()            on every load, including a reload
 *   PanelController.show()     every time the panel is shown
 *
 * **Callers must not await this.** From manifest v5, `panels.create`, `panels.show`
 * and `panels.hide` have a 300 ms timeout, and a heartbeat plus a root resolution
 * can exceed that. It is deliberately fire-and-forget.
 *
 * Returns false when nothing is remembered yet, which is the honest answer on a
 * first run: the panel picks a folder and that is what gets remembered.
 */
export async function startFromPersisted(opts: ExporterEvents = {}): Promise<boolean> {
  // Never install a second loop: create() and show() can both fire.
  if (running()) return true;

  // kwik.json first: it is the copy another process can write, so it is the
  // newer answer whenever both exist. localStorage is the pre-file fallback.
  const config = await readConfig();
  const root = (config && config.root) || persistedRoot();
  if (!root) return false;

  await start(root, opts);
  return true;
}

/**
 * sessionForRoot — resolve a root into folders without installing a loop.
 *
 * The panel needs this: it has to put its own React state on the same three
 * folders the client would poll, before start() runs, or the UI renders
 * "please set a folder" over a session that is already working.
 */
export async function sessionForRoot(root: string): Promise<Session> {
  const resolved = emptySession();
  if (!root) return resolved;
  await resolveSession(root, resolved);
  await adopt(resolved);
  return resolved;
}

/** The config as another process would read it, or null when there is none yet. */
export async function readKwikConfig(): Promise<KwikConfig | null> {
  return readConfig();
}
