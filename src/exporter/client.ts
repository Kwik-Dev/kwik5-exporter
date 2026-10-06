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

import { HEARTBEAT_EVERY_MS, POLL_EVERY_MS, heartbeatPayload, okResult, errorResult, selectNext } from "./protocol";
import { ensureMailbox, readCommands, removeCommand, writeHeartbeat, writeResult } from "./mailbox";
import { activeDocumentName, coverageIssues, emptySession, execute, photoshopVersion, resolveSession, Session } from "./verbs";

export const PLUGIN_VERSION = "0.1.0";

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

  // Fail loudly in the console if this build cannot answer a verb the contract
  // lists: the CLI would otherwise just time out with no explanation.
  const missing = coverageIssues();
  if (missing.length > 0) {
    console.warn("exporter: this build cannot answer", missing.join(", "));
  }

  // Beat once immediately, so `kwik exporter status` is useful the moment the
  // panel opens rather than a second later.
  await beat();

  beatTimer = setInterval(() => void beat(), HEARTBEAT_EVERY_MS);
  pollTimer = setInterval(() => void poll(), POLL_EVERY_MS);
}

/** stop() — tear the loop down. Called when the panel unmounts. */
export function stop(): void {
  if (pollTimer !== null) clearInterval(pollTimer);
  if (beatTimer !== null) clearInterval(beatTimer);
  pollTimer = null;
  beatTimer = null;
  polling = false;
  beating = false;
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
 * Exported so a test or the panel's own console can drive a single tick; the
 * loop simply calls it. Ordering is the contract: the result is durable before
 * the command disappears (§2.5), and a command past its deadline is skipped
 * because the CLI has already reported that timeout.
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
