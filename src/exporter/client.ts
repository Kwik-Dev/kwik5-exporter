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
  errorResult,
  heartbeatPayload,
  okResult,
  selectNext,
} from "./protocol";
import { ensureMailbox, readCommands, removeCommand, writeHeartbeat, writeResult } from "./mailbox";
import { activeDocumentName, coverageIssues, emptySession, execute, photoshopVersion, resolveSession, Session } from "./verbs";

// From the shipped manifest rather than a literal, so the version the CLI
// compares (PROTOCOL.md §7) cannot drift from the one in the bundle.
const manifest = require("../../plugin/manifest.json");
export const PLUGIN_VERSION: string = String(manifest.version || "");

export interface ExporterEvents {
  onCommand?: (verb: string, id: string) => void;
  onResult?: (verb: string, ok: boolean, message?: string) => void;
}

let pollTimer: ReturnType<typeof setInterval> | null = null;
let beatTimer: ReturnType<typeof setInterval> | null = null;
let session: Session = emptySession();
let polling = false;
let beating = false;
let events: ExporterEvents = {};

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

  // Committed to this root, so remember it: this is what a reload resumes.
  persistRoot(session.root);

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
  pollTimer = null;
  beatTimer = null;
}

/** setRoot(root) — point an already-running client at a different project. */
export async function setRoot(root: string): Promise<void> {
  session = emptySession();
  if (root) await resolveSession(root, session);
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
    // not to whatever the panel's own folder picker last held.
    persistRoot(session.root);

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

  const root = persistedRoot();
  if (!root) return false;

  await start(root, opts);
  return true;
}
