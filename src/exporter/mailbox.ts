/**
 * exporter/mailbox.ts — the UXP half: reading, writing and removing the files
 * that make up the mailbox (PROTOCOL.md §2).
 *
 * All the judgement lives in protocol.ts; this file only moves bytes. Two rules
 * from the contract are implemented here and nowhere else:
 *
 *  - writes are temp-file-then-rename, so the CLI never reads a half-written
 *    command or result (§2.5);
 *  - the result is written *before* the command is deleted, so a crash cannot
 *    lose an answer that was already produced.
 */

import { mailboxPaths, resultFileName } from "./protocol";

const fs = require("uxp").storage.localFileSystem;

type Entry = any;

/**
 * fileUrl turns a native path into the URL UXP expects.
 *
 * A Windows path needs a leading slash after the scheme (`file:/C:/…`); a POSIX
 * path already has one. Everything is normalised to forward slashes first.
 */
export function fileUrl(path: string): string {
  const clean = String(path).replace(/\\/g, "/");
  return `file:${/^[A-Za-z]:/.test(clean) ? "/" + clean : clean}`;
}

/**
 * ensureFolder walks down from the root, creating what is missing.
 *
 * The base case is the filesystem root: without it a path that has no ancestor
 * to walk up to (the root itself, a bare segment, a drive root) would recurse
 * forever, because the trailing-separator strip turns the one terminating path
 * into the one that cannot terminate.
 */
export async function ensureFolder(path: string): Promise<Entry> {
  const clean = String(path).replace(/[/\\]+$/, "");

  if (clean === "") {
    return fs.getEntryWithUrl("file:/");
  }

  try {
    const entry = await fs.getEntryWithUrl(fileUrl(clean));
    if (entry && entry.isFolder) return entry;
  } catch (_) {
    // fall through and create it
  }

  const parts = clean.split(/[/\\]/);
  const name = parts.pop();
  const parentPath = parts.join("/");

  if (!name || parentPath === clean) {
    throw new Error(`cannot create folder: ${path}`);
  }

  const parent = await ensureFolder(parentPath);
  return parent.createFolder(name);
}

/** ensureMailbox creates the three directories and returns their entries. */
export async function ensureMailbox(root: string) {
  const paths = mailboxPaths(root);
  return {
    paths,
    outbox: await ensureFolder(paths.outbox),
    inbox: await ensureFolder(paths.inbox),
    dir: await ensureFolder(paths.dir),
  };
}

export async function readJson(entry: Entry): Promise<unknown> {
  const text = await entry.read();
  return JSON.parse(String(text));
}

/**
 * writeJsonAtomic writes `<name>` via a temp sibling and an overwriting rename.
 *
 * `renameEntry` takes `{ overwrite: true }` (UXP storage API), which is what
 * makes this actually atomic. Deleting the target first — the obvious way to
 * satisfy "no rename over an existing file" — would instead leave the file
 * *missing* for a moment, and this writes the heartbeat once a second. The CLI
 * reads that file to decide whether the panel is connected, so a missing window
 * is a spurious "exporter not connected" / 409 no_plugin on a live panel.
 */
export async function writeJsonAtomic(folder: Entry, name: string, value: unknown): Promise<void> {
  const tmp = `${name}.tmp`;
  const file = await folder.createFile(tmp, { overwrite: true });
  await file.write(JSON.stringify(value, null, 2));
  await folder.renameEntry(file, name, { overwrite: true });
}

/** listJson returns the JSON entries in a folder, ignoring temp files. */
export async function listJson(folder: Entry): Promise<Entry[]> {
  const entries = await folder.getEntries();
  return entries.filter((e: Entry) => e.isFile && e.name.endsWith(".json") && !e.name.endsWith(".tmp"));
}

export async function readCommands(outbox: Entry): Promise<unknown[]> {
  const entries = await listJson(outbox);
  const commands: unknown[] = [];
  for (const entry of entries) {
    try {
      commands.push(await readJson(entry));
    } catch (e) {
      // A malformed command must not stop the poll: leave it (the CLI sweeps it)
      // and keep looking for work.
      console.warn("exporter: cannot read command", entry.name, e);
    }
  }
  return commands;
}

export async function writeResult(inbox: Entry, result: { id: string }): Promise<void> {
  await writeJsonAtomic(inbox, resultFileName(result.id), result);
}

/** removeCommand deletes the command file, called only after its result is durable. */
export async function removeCommand(outbox: Entry, id: string): Promise<void> {
  try {
    const entry = await outbox.getEntry(`${id}.json`);
    await entry.delete();
  } catch (e) {
    console.warn("exporter: cannot delete command", id, e);
  }
}

export async function writeHeartbeat(dir: Entry, payload: unknown): Promise<void> {
  await writeJsonAtomic(dir, "plugin.json", payload);
}

/**
 * resolveProjectRoot turns a folder the user selected into the project root.
 *
 * The panel's own persisted folder is the first answer; a folder that has not
 * been pointed at a kwik project yet is walked upward looking for the
 * `.kwik/project.json` marker the CLI writes (PROTOCOL.md §2.1).
 */
export async function resolveProjectRoot(folder: Entry): Promise<string> {
  if (!folder || !folder.nativePath) return "";
  if (await hasMarker(folder)) return folder.nativePath;

  let current = folder.nativePath;
  for (let i = 0; i < 8; i++) {
    const parent = current.replace(/[/\\]+$/, "").split(/[/\\]/).slice(0, -1).join("/");
    if (!parent || parent === current) break;
    const entry = await entryOrNull(parent);
    if (entry && (await hasMarker(entry))) return parent;
    current = parent;
  }
  return folder.nativePath;
}

async function hasMarker(folder: Entry): Promise<boolean> {
  try {
    const kwik = await folder.getEntry(".kwik");
    return Boolean(kwik && kwik.isFolder);
  } catch (_) {
    return false;
  }
}

export async function entryOrNull(path: string): Promise<Entry | null> {
  try {
    return await fs.getEntryWithUrl(fileUrl(path));
  } catch (_) {
    return null;
  }
}
