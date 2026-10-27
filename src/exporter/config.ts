/**
 * exporter/config.ts — reading and writing `kwik.json`, the last opened folders.
 *
 * The file lives in the plugin's own data folder (`plugin-data:/`, see
 * `getDataFolder()`), which is the only place a UXP plugin can write without a
 * picker and without a permission grant. It is therefore the one handshake two
 * processes can share without either of them knowing the other's storage:
 *
 *   another process writes  { "root": "/…/MyBook" }  →  the panel opens it
 *   the panel writes        { root, psdFolder, … }   →  another process reads it
 *
 * Precedence at startup is kwik.json, then the panel's `localStorage` tokens
 * (which predate it and are still written, so an older build keeps working).
 *
 * The judgement — what a usable path is, what an unknown version means — lives
 * in protocol.ts, which is pure and tested headless. This file moves bytes.
 */

import {
  CONFIG_FILE,
  KwikConfig,
  applyConfig,
  parseConfig,
} from "./protocol";
import { writeJsonAtomic } from "./mailbox";

const fs = require("uxp").storage.localFileSystem;

/** Cached so a 2-second watch does not re-resolve the data folder each time. */
let folderCache: any = null;
let pathCache = "";

/**
 * dataFolder — the plugin's writable data folder.
 *
 * Throws when the host has no such concept (very old UXP). Callers treat that as
 * "config is unavailable" rather than as a failure: the panel's own storage is
 * still there, so the exporter keeps working, just without the handshake.
 */
async function dataFolder(): Promise<any> {
  if (folderCache) return folderCache;
  if (typeof fs.getDataFolder !== "function") {
    throw new Error("this UXP host has no plugin data folder");
  }
  folderCache = await fs.getDataFolder();
  return folderCache;
}

/**
 * configPath — where kwik.json lives, as a native path.
 *
 * Exported because it is the one thing a caller outside Photoshop cannot derive
 * (the path is keyed by host version and install channel), so it is reported in
 * `project.status` and logged at startup.
 */
export async function configPath(): Promise<string> {
  if (pathCache) return pathCache;
  const folder = await dataFolder();
  const base = String(folder.nativePath || "").replace(/[/\\]+$/, "");
  pathCache = `${base}/${CONFIG_FILE}`;
  return pathCache;
}

/**
 * parseJsonText — JSON from a file another process wrote.
 *
 * A leading UTF-8 BOM is stripped rather than fatal: PowerShell 5.1's default
 * `Set-Content -Encoding UTF8` writes one, and so does Notepad, so the most
 * ordinary way to create this file on Windows on a machine the panel is meant to
 * be handed a session on. `JSON.parse` rejects a BOM outright.
 */
function parseJsonText(text: string): unknown {
  return JSON.parse(String(text).replace(/^\uFEFF/, ""));
}

/**
 * readConfig — the config on disk, or null.
 *
 * Absent and malformed are different, and only one is quiet: "no file yet" is
 * the ordinary first run, while a file that will not parse is worth a warning
 * (the next write repairs it, but the user's session was lost and that should be
 * visible in the console).
 */
export async function readConfig(): Promise<KwikConfig | null> {
  let text: string;
  try {
    const folder = await dataFolder();
    const entry = await folder.getEntry(CONFIG_FILE);
    if (!entry || !entry.isFile) return null;
    text = String(await entry.read());
  } catch (_) {
    // no file yet, or no data folder: the panel falls back to localStorage
    return null;
  }

  try {
    return parseConfig(parseJsonText(text));
  } catch (e) {
    console.warn(`exporter: ${CONFIG_FILE} is not valid JSON; ignoring it`, e);
    return null;
  }
}

/**
 * saveConfig — merge `patch` into the file and return what was written.
 *
 * Read-modify-write, because the file is shared: another process may have put
 * keys here this build knows nothing about, and dropping them would make the
 * handshake one-way from the panel's side. Those keys are carried through
 * untouched; only the fields in the patch are rewritten.
 *
 * Returns null when the write failed. Every caller treats that as non-fatal —
 * losing the memory is not worth breaking an export over — but it is logged,
 * and the caller's change-detection then keeps retrying instead of assuming it
 * stuck.
 */
export async function saveConfig(patch: Partial<KwikConfig>): Promise<KwikConfig | null> {
  try {
    const folder = await dataFolder();

    let raw: Record<string, unknown> = {};
    try {
      const entry = await folder.getEntry(CONFIG_FILE);
      const parsed = parseJsonText(String(await entry.read()));
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
        raw = parsed as Record<string, unknown>;
      }
    } catch (_) {
      // absent or unreadable: start from an empty document and write a whole one
    }

    const next = applyConfig(parseConfig(raw), patch);
    // writeJsonAtomic, not createFile+write: a reader can poll this file, and a
    // half-written kwik.json would be a config the watcher throws away.
    await writeJsonAtomic(folder, CONFIG_FILE, { ...raw, ...next });
    return next;
  } catch (e) {
    console.warn(`exporter: cannot write ${CONFIG_FILE}`, e);
    return null;
  }
}
